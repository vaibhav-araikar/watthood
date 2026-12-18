import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import mongoose from 'mongoose';
import { paymentFixture } from './paymentFixture.mjs';
import { BillingTerms, Invoice, InvoicePosting, PaymentAttempt } from '../src/models/paymentFoundation.model.js';
import { PaymentCheckout, PaymentEvent, PaymentCapture } from '../src/models/paymentFlow.model.js';
import { createTestPaymentFlow } from '../src/services/paymentFlow.service.js';
import { simulatedWebhookRouter } from '../src/services/paymentWebhook.js';

const randomId = () => randomBytes(16).toString('hex');
const name = 'wh_test_pay_' + randomBytes(10).toString('hex');
const account = 'test_' + randomId();
const secret = randomBytes(32);
const sign = body => createHmac('sha256', secret).update(body).digest('hex');
const status = expected => error => error.status === expected;
const objectId = value => new mongoose.Types.ObjectId(value);
let created = false;
let server;
let stage = 'setup';
let flow;

async function fixture({ zero = false, legacy = false } = {}) {
  const { booking, session, terms } = paymentFixture();
  if (zero) Object.assign(session, { energyConsumedWh: 0, electricityCostPaise: 0 });
  for (const record of [booking, session]) {
    for (const key of Object.keys(record)) {
      if (key === '_id' || key.endsWith('Id')) record[key] = objectId(record[key]);
    }
  }
  const db = mongoose.connection.db;
  await db.collection('bookings').insertOne(booking);
  await db.collection('chargingSessions').insertOne(session);
  if (!legacy) await BillingTerms.create(terms);
  return { driver: String(session.driverId), chargingId: String(session._id) };
}
async function newOrder() {
  const { driver, chargingId } = await fixture();
  const { invoiceId } = await flow.issueInvoice(driver, chargingId);
  const order = await flow.checkout(driver, invoiceId);
  return { driver, invoiceId, order };
}
function capture(order, changes = {}) {
  return { ...order, mode: 'test', provider: 'fake', account, type: 'captured',
    paymentId: randomId(), eventId: randomId(), ...changes };
}
function receive(event) {
  const raw = Buffer.from(JSON.stringify(event));
  return flow.receive(raw, sign(raw));
}
async function callWebhook(body, signature = sign(body), type = 'application/json') {
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/hooks/fake', {
    method: 'POST', body, headers: { 'Content-Type': type, 'x-test-signature': signature },
    signal: AbortSignal.timeout(30000)
  });
  await response.text();
  return response.status;
}
// Inject a failure only in this verifier, immediately after the actual database write.
async function forceAbort(Model, run, http = false) {
  const original = Model.create;
  const failure = new Error('Synthetic failure');
  Model.create = async function (...args) {
    await original.apply(this, args);
    throw failure;
  };
  try {
    if (http) assert.equal(await run(), 503);
    else await assert.rejects(run, error => error === failure);
  }
  finally { Model.create = original; }
}

try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  stage = 'isolated connection';
  await mongoose.connect(uri, { dbName: name, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_pay_[a-f0-9]{20}$/);
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  created = true;
  stage = 'create indexes';
  flow = await createTestPaymentFlow({ account, secret });
  const first = await fixture();
  const { driver, chargingId } = first;
  const stranger = String(new mongoose.Types.ObjectId());
  stage = 'participant and legacy checks';
  await assert.rejects(flow.issueInvoice(stranger, chargingId), status(404));
  const legacy = await fixture({ legacy: true });
  await assert.rejects(flow.issueInvoice(legacy.driver, legacy.chargingId), status(409));
  assert.equal(await Invoice.countDocuments(), 0);

  stage = 'invoice rollback and concurrent issue';
  const issue = () => flow.issueInvoice(driver, chargingId);
  await forceAbort(InvoicePosting, issue);
  assert.equal(await Invoice.countDocuments(), 0);
  assert.equal(await InvoicePosting.countDocuments(), 0);
  const [bill, retry] = await Promise.all([issue(), issue()]);
  assert.deepEqual(bill, retry);
  assert.equal(bill.totalPaise, 16800);
  assert.equal(await Invoice.countDocuments(), 1);
  assert.equal(await InvoicePosting.countDocuments(), 1);
  console.log('PASS: Driver isolation, missing terms, transactional invoice rollback and concurrent issuance');

  stage = 'checkout replay';
  const checkout = () => flow.checkout(driver, bill.invoiceId);
  await assert.rejects(flow.checkout(stranger, bill.invoiceId), status(404));
  await forceAbort(PaymentCheckout, checkout);
  assert.equal(await PaymentAttempt.countDocuments(), 0);
  assert.equal(await PaymentCheckout.countDocuments(), 0);
  const [order, same] = await Promise.all([checkout(), checkout()]);
  assert.deepEqual(order, same);
  assert.equal(order.amountPaise, bill.totalPaise);
  assert.equal(await PaymentAttempt.countDocuments(), 1);
  assert.equal(await PaymentCheckout.countDocuments(), 1);
  const free = await fixture({ zero: true });
  const zero = await flow.issueInvoice(free.driver, free.chargingId);
  assert.equal(zero.totalPaise, 0);
  await assert.rejects(flow.checkout(free.driver, zero.invoiceId), status(409));
  assert.equal(await InvoicePosting.countDocuments(), 1);
  assert.equal(await PaymentAttempt.countDocuments(), 1);
  console.log('PASS: Checkout rollback, one reusable fake order and zero balance suppression');

  stage = 'loopback signed receipt';
  const app = express();
  app.use('/hooks', simulatedWebhookRouter(flow));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const event = capture(order);
  const body = JSON.stringify(event);
  assert.equal(await callWebhook(body + ' ', sign(body)), 401);
  assert.equal(await callWebhook('{'), 400);
  assert.equal(await callWebhook(body, sign(body), 'text/plain'), 415);
  assert.equal(await callWebhook('x'.repeat(4097)), 413);
  assert.equal(await callWebhook(JSON.stringify({ ...event, account: 'test_badaccount' })), 400);
  assert.equal(await PaymentEvent.countDocuments(), 0);
  // A storage failure must not produce a success acknowledgement.
  await forceAbort(PaymentEvent, () => callWebhook(body), true);
  assert.equal(await PaymentEvent.countDocuments(), 0);
  assert.deepEqual(await Promise.all([callWebhook(body), callWebhook(body)]), [202, 202]);
  assert.equal(await callWebhook(JSON.stringify({ ...event, amountPaise: 1 })), 409);
  assert.equal(await PaymentEvent.countDocuments(), 1);
  assert.equal(await PaymentCapture.countDocuments(), 0);
  const receipt = await PaymentEvent.findOne().lean();
  assert.equal(receipt.status, 'pending');
  assert.ok(!('raw' in receipt || 'signature' in receipt || 'secret' in receipt));
  console.log('PASS: Loopback HTTP signature, body limits, durable receipt and replay protection');

  stage = 'capture rollback and recovery';
  await forceAbort(PaymentCapture, () => flow.processEvent(event.eventId));
  assert.equal(await PaymentCapture.countDocuments(), 0);
  assert.equal((await PaymentEvent.findOne()).status, 'pending');
  assert.equal((await PaymentCheckout.findOne()).status, 'ready');
  flow = await createTestPaymentFlow({ account, secret });
  const duplicate = capture(order, { paymentId: event.paymentId });
  await receive(duplicate);
  const results = await Promise.all([flow.processEvent(event.eventId), flow.processEvent(duplicate.eventId)]);
  assert.deepEqual(results.sort(), ['applied', 'duplicate']);
  assert.equal(await PaymentCapture.countDocuments(), 1);
  const applied = await PaymentCapture.findOne().lean();
  assert.equal(applied.clearingDebitPaise, bill.totalPaise);
  assert.equal(applied.receivableCreditPaise, bill.totalPaise);
  await assert.rejects(checkout(), status(409));
  await receive(capture(order, { type: 'authorized', paymentId: event.paymentId }));
  assert.deepEqual(await flow.drainPending(), ['observed']);
  assert.equal((await PaymentCheckout.findOne()).status, 'captured');
  assert.deepEqual(await flow.drainPending(), []);
  console.log('PASS: Post-write rollback, pending recovery, concurrent capture deduplication and late authorization');

  stage = 'review handling';
  const mismatch = await newOrder();
  const reuse = await newOrder();
  for (const item of [capture(order), capture(mismatch.order, { amountPaise: 1 }),
    capture(reuse.order, { paymentId: event.paymentId }), capture(order, { orderId: randomId() })]) {
    await receive(item);
    assert.equal(await flow.processEvent(item.eventId), 'review');
  }
  assert.equal(await PaymentCheckout.countDocuments({ status: 'review' }), 3);
  assert.equal(await PaymentCapture.countDocuments(), 1);
  await assert.rejects(flow.checkout(mismatch.driver, mismatch.invoiceId), status(409));
  console.log('PASS: Extra capture, amount mismatch, reused payment ID and unknown order held for review');
} catch (error) {
  console.error('FAIL: Payment simulator at ' + stage + ' (' +
    (Number.isInteger(error.code) ? 'code ' + error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  if (server) {
    server.closeAllConnections();
    server.close();
  }
  try {
    if (created) {
      const db = mongoose.connection.db;
      assert.equal(db.databaseName, name);
      assert.match(name, /^wh_test_pay_[a-f0-9]{20}$/);
      assert.equal(await db.dropDatabase(), true);
      console.log('PASS: Temporary simulator database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
