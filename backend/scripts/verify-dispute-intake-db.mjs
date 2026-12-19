import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { Dispute, DisputeEvent } from '../src/models/dispute.model.js';
import { openTestCase as open, getTestCaseReceipt as read } from '../src/services/disputeIntake.service.js';

const name = 'wh_test_disputes_' + randomBytes(10).toString('hex');
const oid = () => new mongoose.Types.ObjectId();
const requestId = () => randomBytes(16).toString('hex');
const payload = category => ({ requestId: requestId(), category, description: 'Synthetic private incident' });
const status = code => error => error.status === code;
let stage = 'test database', owned;
try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI, /^mongodb(\+srv)?:\/\//);
  delete process.env.DISPUTES_TEST_ENABLED;
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI, {
    dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000
  });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_disputes_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  const { session, booking, host, charger, initial, final } = sessionReviewFixture();
  const id = String(booking._id);
  const insert = (collection, data) => db.collection(collection).insertOne(data);
  for (const [collection, data] of [['bookings', booking], ['chargingSessions', session],
    ['hosts', host], ['chargers', charger], ['meterReadings', initial], ['meterReadings', final]]) {
    await insert(collection, data);
  }
  async function account(userId, role = 'driver') {
    const login = oid();
    await insert('users', { _id: userId, role, emailVerifiedAt: new Date(), accountStatus: 'active' });
    await insert('authSessions', { _id: login, userId, expiresAt: new Date(Date.now() + 1800000), revokedAt: null });
    return { scope: 'account', userId: String(userId), sessionId: String(login) };
  }
  const driver = await account(booking.driverId), owner = await account(host.userId, 'verified_host');
  const stranger = await account(oid());
  const change = (collection, key, data) => db.collection(collection).updateOne({ _id: key }, { $set: data });
  const input = payload('meter');
  const submit = () => open(driver, id, input);
  stage = 'activation and indexes';
  await assert.rejects(submit(), status(503));
  process.env.DISPUTES_TEST_ENABLED = 'true';
  await Dispute.createCollection();
  await DisputeEvent.createCollection();
  await assert.rejects(submit(), status(503));
  await Dispute.createIndexes();
  await assert.rejects(submit(), status(503));
  await DisputeEvent.createIndexes();
  await assert.rejects(open(stranger, id, input), status(404));
  await assert.rejects(open({ ...driver, sessionId: owner.sessionId }, id, input), status(401));
  await assert.rejects(open(driver, id, { ...input, reporterId: host.userId }), status(400));
  await change('users', booking.driverId, { accountStatus: 'suspended' });
  await assert.rejects(submit(), status(401));
  await change('users', booking.driverId, { accountStatus: 'active' });
  await change('hosts', host._id, { status: 'suspended' });
  await assert.rejects(open(owner, id, input), status(404));
  await change('hosts', host._id, { status: 'approved' });
  await change('chargingSessions', session._id, { driverId: oid() });
  await assert.rejects(submit(), status(409));
  await change('chargingSessions', session._id, { driverId: booking.driverId });
  assert.equal(await Dispute.countDocuments(), 0);
  console.log('PASS: Test gate, required indexes, login binding, account eligibility and session ownership');

  // Synthetic markers detect unintended changes during billing and meter intake.
  const invoiceId = oid();
  await insert('invoices', { _id: invoiceId, bookingId: booking._id, sessionId: session._id, marker: 'unchanged' });
  await insert('paymentSettlementJournal', { invoiceId, marker: 'unchanged' });
  await insert('reviews', { bookingId: booking._id, marker: 'unchanged' });
  const snapshot = async () => {
    const result = {};
    for (const collection of ['bookings','bookingSlots','chargingSessions','chargers','meterReadings','reviews',
      'invoices','paymentEvents','paymentSettlementJournal','paymentCheckouts','paymentCaptures','payouts']) {
      result[collection] = await db.collection(collection).find().sort({ _id: 1 }).toArray();
    }
    return result;
  };
  const baseline = await snapshot();
  stage = 'transaction rollback';
  // Force an error after both writes, inside the isolated verifier process.
  const create = DisputeEvent.create;
  let faultReached = false;
  try {
    DisputeEvent.create = async function (...args) {
      await create.apply(this, args);
      faultReached = true;
      throw new Error('Synthetic failure');
    };
    await assert.rejects(submit(), status(503));
  } finally { DisputeEvent.create = create; }
  assert.ok(faultReached);
  assert.equal(await Dispute.countDocuments(), 0);
  assert.equal(await DisputeEvent.countDocuments(), 0);
  console.log('PASS: Forced post-write failure rolled back the case and audit event');

  stage = 'concurrent submissions and replays';
  const replies = await Promise.all([submit(), submit(), submit()]);
  const first = replies.find(r => !r.replayed);
  assert.equal(replies.filter(r => r.replayed).length, 2);
  assert.equal(new Set(replies.map(r => r.id)).size, 1);
  assert.deepEqual(Object.keys(first).sort(), ['category','createdAt','id','kind','replayed','status']);
  assert.equal(first.kind, 'dispute');
  assert.equal(first.category, 'meter');
  assert.equal(first.status, 'opened');
  const { replayed, ...expected } = first;
  assert.deepEqual(await read(driver, first.id), expected);
  await assert.rejects(read(owner, first.id), status(404));
  await assert.rejects(read(stranger, first.id), status(404));
  await assert.rejects(open(driver, id, { ...input, description: 'Different details' }), status(409));
  await assert.rejects(open(driver, String(oid()), input), status(409));
  await assert.rejects(open(driver, id, payload('meter')), status(409));
  const other = await open(owner, id, input);
  assert.notEqual(other.id, first.id);
  await assert.rejects(read(driver, other.id), status(404));
  const race = await Promise.allSettled([open(driver, id, payload('billing')), open(driver, id, payload('billing'))]);
  assert.equal(race.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(race.find(item => item.status === 'rejected').reason.status, 409);
  assert.equal(await Dispute.countDocuments(), 3);
  assert.equal(await DisputeEvent.countDocuments(), 3);
  const stored = await Dispute.findById(first.id);
  assert.equal(stored.description, undefined);
  assert.equal(stored.requestId, undefined);
  assert.deepEqual(stored.toJSON(), expected);
  assert.equal(String(stored.sessionId), String(session._id));
  const raw = await Dispute.findById(first.id).select('+description +requestId').lean();
  assert.equal(raw.description, input.description);
  await assert.rejects(Dispute.collection.insertOne({ ...raw, _id: oid(), category: 'conduct', kind: 'report', sessionId: null }),
    { code: 11000 });
  const event = await DisputeEvent.findOne({ caseId: first.id }).lean();
  await assert.rejects(DisputeEvent.collection.insertOne({ ...event, _id: oid() }), { code: 11000 });
  await assert.rejects(Dispute.updateOne({}, { $set: { description: 'Change' } }), /append-only/);
  await assert.rejects(DisputeEvent.deleteMany({}), /append-only/);
  console.log('PASS: Concurrent replay, conflicting keys, independent participants, private receipts and audit uniqueness');

  assert.deepEqual(await snapshot(), baseline);
  console.log('PASS: Billing and meter intake leave payment, review and session fixtures unchanged');
  stage = 'safety intake and financial isolation';
  const cancelled = { ...booking, _id: oid(), status: 'cancelled' };
  await insert('bookings', cancelled);
  const active = { ...booking, _id: oid(), status: 'in_progress' };
  const charging = { ...session, _id: oid(), bookingId: active._id, status: 'awaiting_final_verification',
    energyConsumedWh: null, electricityCostPaise: null };
  await insert('bookings', active);
  await insert('chargingSessions', charging);
  await insert('bookingSlots', { bookingId: active._id, chargerId: active.chargerId });
  await change('chargers', charger._id, { availabilityStatus: 'occupied' });
  const before = await snapshot();
  const activeMeter = await open(driver, String(active._id), payload('meter'));
  assert.equal(activeMeter.kind, 'dispute');
  await assert.rejects(open(driver, String(active._id), payload('billing')), status(409));
  await change('hosts', host._id, { status: 'suspended' });
  const reports = await Promise.all([open(driver, String(cancelled._id), payload('safety')),
    open(driver, String(cancelled._id), payload('safety'))]);
  assert.equal(reports[0].kind, 'report');
  assert.notEqual(reports[0].id, reports[1].id);
  assert.deepEqual(await snapshot(), before);
  assert.equal(await Dispute.countDocuments(), 6);
  const opened = await DisputeEvent.find().lean();
  assert.equal(opened.length, 6);
  for (const entry of opened) {
    const row = await Dispute.findById(entry.caseId).lean();
    assert.equal(String(row.reporterId), String(entry.actorId));
    assert.equal(String(entry.loginId), row.reporterRole === 'host' ? owner.sessionId : driver.sessionId);
    assert.equal(entry.revision, 1);
    assert.equal(entry.action, 'opened');
    assert.equal(entry.description, undefined);
  }
  await change('authSessions', new mongoose.Types.ObjectId(driver.sessionId), { revokedAt: new Date() });
  await assert.rejects(read(driver, first.id), status(401));
  await assert.rejects(submit(), status(401));
  await change('authSessions', new mongoose.Types.ObjectId(owner.sessionId), { expiresAt: new Date(0) });
  await assert.rejects(read(owner, other.id), status(401));
  delete process.env.DISPUTES_TEST_ENABLED;
  await assert.rejects(read(driver, first.id), status(503));
  console.log('PASS: Separate safety incidents, retained occupancy, unchanged booking data and session revocation');
} catch (error) {
  console.error('FAIL: Case intake at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      assert.equal(owned.databaseName, name);
      assert.match(name, /^wh_test_disputes_[a-f0-9]{20}$/);
      assert.equal(await owned.dropDatabase(), true);
      console.log('PASS: Temporary dispute intake database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
