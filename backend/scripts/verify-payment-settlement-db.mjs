import assert from 'node:assert/strict';
import { randomBytes, createHmac } from 'node:crypto';
import mongoose from 'mongoose';
import { paymentFixture } from './paymentFixture.mjs';
import { BillingTerms } from '../src/models/paymentFoundation.model.js';
import { PaymentCheckout } from '../src/models/paymentFlow.model.js';
import Journal from '../src/models/paymentSettlement.model.js';
import { createTestPaymentFlow } from '../src/services/paymentFlow.service.js';
import { createTestSettlement } from '../src/services/paymentSettlement.service.js';

const key = () => randomBytes(16).toString('hex');
const account = 'test_' + key();
const secret = randomBytes(32);
const name = 'wh_test_pay_' + randomBytes(10).toString('hex');
const oid = value => new mongoose.Types.ObjectId(value);
const conflict = error => error.status === 409;
let created = false;
let stage = 'setup';
let flow;
let service;

async function receive(event) {
  const raw = Buffer.from(JSON.stringify(event));
  return flow.receive(raw, createHmac('sha256', secret).update(raw).digest('hex'));
}
async function seed() {
  const { booking, session, terms } = paymentFixture();
  for (const item of [booking, session]) {
    for (const field of Object.keys(item)) {
      if (field === '_id' || field.endsWith('Id')) item[field] = oid(item[field]);
    }
  }
  const db = mongoose.connection.db;
  const host = { _id: booking.hostId, userId: new mongoose.Types.ObjectId(), status: 'approved' };
  await db.collection('hosts').insertOne(host);
  await db.collection('testPayees').insertOne({ _id: host._id, userId: host.userId,
    account, mode: 'test', verified: true, enabled: true });
  await db.collection('bookings').insertOne(booking);
  await db.collection('chargingSessions').insertOne(session);
  await BillingTerms.create(terms);
  const driver = String(booking.driverId);
  const { invoiceId } = await flow.issueInvoice(driver, String(session._id));
  const order = await flow.checkout(driver, invoiceId);
  const event = { ...order, mode: 'test', provider: 'fake', account, type: 'captured',
    paymentId: key(), eventId: key() };
  const statement = { account, mode: 'test', provider: 'fake', currency: 'INR',
    paymentId: event.paymentId, orderId: event.orderId, hostId: String(host._id),
    capturedPaise: 16800, refundedPaise: 0, paidPaise: 0 };
  return { id: invoiceId, event, statement, host };
}
async function apply(event) {
  await receive(event);
  assert.equal(await flow.processEvent(event.eventId), 'applied');
}
async function paid() {
  const data = await seed();
  await apply(data.event);
  return data;
}

try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  await mongoose.connect(uri, { dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_pay_[a-f0-9]{20}$/);
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  created = true;
  stage = 'indexes and capture gate';
  flow = await createTestPaymentFlow({ account, secret });
  service = await createTestSettlement(account);
  const { id, statement, event, host } = await seed();
  const partial = { hostPaise: 4000, feePaise: 200, taxPaise: 0 };
  await assert.rejects(service.reservePayout(id, key(), statement), conflict);
  await apply(event);
  const mismatch = { ...statement, paidPaise: 1 };
  const report = await service.reconcile(id, mismatch);
  assert.equal(report.held, true);
  assert.deepEqual(report.differences, ['paidPaise']);
  await assert.rejects(service.reservePayout(id, key(), mismatch), conflict);
  await assert.rejects(service.reserveRefund(id, key(), partial, { ...statement, paymentId: key() }), conflict);
  const other = await createTestSettlement('test_' + key());
  await assert.rejects(other.reconcile(id, statement), error => error.status === 404);
  assert.equal(await Journal.countDocuments(), 0);
  console.log('PASS: Captured payment, merchant isolation and statement matching required');

  stage = 'refund rollback';
  const request = key();
  const reserve = () => service.reserveRefund(id, request, partial, statement);
  const before = await PaymentCheckout.findOne({ invoiceId: id }).lean();
  const original = Journal.create;
  const failure = new Error('Abort after settlement journal write');
  Journal.create = async function (...args) {
    await original.apply(this, args);
    throw failure;
  };
  try { await assert.rejects(reserve, error => error === failure); }
  finally { Journal.create = original; }
  assert.equal(await Journal.countDocuments(), 0);
  assert.equal((await PaymentCheckout.findOne({ invoiceId: id }).lean()).__v, before.__v);
  stage = 'concurrent partial refund';
  const [a, b] = await Promise.all([reserve(), reserve()]);
  assert.deepEqual(a, b);
  await assert.rejects(service.reserveRefund(id, request, { ...partial, feePaise: 5 }, statement), conflict);
  await assert.rejects(service.reservePayout(id, key(), statement), conflict);
  const receipt = { ...statement, ...partial, refundedPaise: 4200, kind: 'refund', operationId: request, outcome: 'confirmed' };
  await assert.rejects(service.resolve(id, request, { ...receipt, refundedPaise: 1 }), conflict);
  service = await createTestSettlement(account);
  assert.equal((await service.reconcile(id, statement)).pendingKind, 'refund');
  const resolve = () => service.resolve(id, request, receipt);
  const [one, two] = await Promise.all([resolve(), resolve()]);
  assert.deepEqual(one, two);
  assert.equal(await Journal.countDocuments({ invoiceId: id }), 2);
  const after = { ...statement, refundedPaise: 4200 };
  assert.equal((await service.reconcile(id, after)).remainingHostPaise, 12000);
  await assert.rejects(service.reserveRefund(id, key(), { ...partial, feePaise: 601 }, after), conflict);
  console.log('PASS: Forced rollback, concurrent refund replay, recovery and cumulative line limits');

  stage = 'host eligibility and disputes';
  const payees = db.collection('testPayees');
  await payees.updateOne({ _id: host._id }, { $set: { enabled: false } });
  await assert.rejects(service.reservePayout(id, key(), after), conflict);
  await payees.updateOne({ _id: host._id }, { $set: { enabled: true } });
  const send = key();
  const payout = () => service.reservePayout(id, send, after);
  const pair = await Promise.all([payout(), payout()]);
  assert.deepEqual(pair[0], pair[1]);
  const dispute = key();
  await service.hold(id, dispute);
  const settlement = { ...after, operationId: send, kind: 'payout', outcome: 'confirmed',
    paidPaise: 12000, hostPaise: 12000, feePaise: 0, taxPaise: 0 };
  await assert.rejects(service.resolve(id, send, settlement), conflict);
  await assert.rejects(service.release(id, key()), conflict);
  await service.release(id, dispute);
  await db.collection('hosts').updateOne({ _id: host._id }, { $set: { status: 'suspended' } });
  await assert.rejects(service.resolve(id, send, settlement), conflict);
  await db.collection('hosts').updateOne({ _id: host._id }, { $set: { status: 'approved' } });
  await service.resolve(id, send, settlement);
  const final = await service.reconcile(id, settlement);
  assert.equal(final.remainingHostPaise, 0);
  assert.equal(final.paidPaise, 12000);
  assert.deepEqual(final.differences, []);
  await assert.rejects(service.reservePayout(id, key(), settlement), conflict);
  await assert.rejects(service.reserveRefund(id, key(), partial, settlement), conflict);
  console.log('PASS: Payee eligibility, dispute hold and release, single remaining host payout');

  stage = 'refund versus payout';
  const second = await paid();
  const ref = key(), pay = key();
  const race = await Promise.allSettled([
    service.reserveRefund(second.id, ref, partial, second.statement),
    service.reservePayout(second.id, pay, second.statement)
  ]);
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(race.find(r => r.status === 'rejected').reason.status, 409);
  assert.equal(await Journal.countDocuments({ invoiceId: second.id }), 1);
  const winner = race.find(r => r.status === 'fulfilled').value;
  const split = winner.kind === 'refund' ? partial : { hostPaise: 16000, feePaise: 0, taxPaise: 0 };
  await service.resolve(second.id, winner.operationId, { ...second.statement, ...split,
    kind: winner.kind, operationId: winner.operationId, outcome: 'failed' });
  assert.equal((await service.reconcile(second.id, second.statement)).pendingKind, null);
  const full = { hostPaise: 16000, feePaise: 800, taxPaise: 0 };
  const all = key();
  await service.reserveRefund(second.id, all, full, second.statement);
  const refunded = { ...second.statement, refundedPaise: 16800 };
  await service.resolve(second.id, all, { ...refunded, ...full, operationId: all, kind: 'refund', outcome: 'confirmed' });
  await assert.rejects(service.reservePayout(second.id, key(), refunded), conflict);
  assert.equal((await service.reconcile(second.id, refunded)).remainingHostPaise, 0);
  console.log('PASS: Refund and payout race, failure release and full refund');

  stage = 'pending and review gating';
  const third = await paid();
  const extra = { ...third.event, eventId: key(), paymentId: key() };
  await receive(extra);
  await assert.rejects(service.reservePayout(third.id, key(), third.statement), conflict);
  assert.equal(await flow.processEvent(extra.eventId), 'review');
  await assert.rejects(service.reservePayout(third.id, key(), third.statement), conflict);
  assert.equal((await service.reconcile(third.id, third.statement)).held, true);
  assert.equal(await Journal.countDocuments({ invoiceId: third.id }), 0);
  console.log('PASS: Pending and conflicting payment events block settlement');
} catch (error) {
  console.error('FAIL: Settlement simulator at ' + stage + ' (' +
    (Number.isInteger(error.code) ? 'code ' + error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  try {
    if (created) {
      const db = mongoose.connection.db;
      assert.equal(db.databaseName, name);
      assert.match(name, /^wh_test_pay_[a-f0-9]{20}$/);
      assert.equal(await db.dropDatabase(), true);
      console.log('PASS: Temporary settlement database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
