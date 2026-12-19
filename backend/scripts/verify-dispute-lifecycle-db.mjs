import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { Dispute, DisputeEvent } from '../src/models/dispute.model.js';
import { DisputeStep, DisputeInspection } from '../src/models/disputeLifecycle.model.js';
import { getTestCaseReceipt, openTestCase } from '../src/services/disputeIntake.service.js';
import { changeTestCase as change, getTestCaseStatus as status, getTestCaseSummary as summary,
  inspectTestCase as inspect } from '../src/services/disputeLifecycle.service.js';

const oid = () => new mongoose.Types.ObjectId();
const key = () => randomBytes(16).toString('hex');
const command = (action, revision, extra = {}) => ({ action, revision, requestId: key(), ...extra });
const resolve = revision => command('resolve', revision, { outcome: 'upheld', finding: 'Private investigation finding' });
const rejects = (promise, code) => assert.rejects(promise, error => error.status === code);
const name = 'wh_test_disputes_' + randomBytes(10).toString('hex');
let owned, stage = 'isolated database';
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
  await rejects(summary({}, oid()), 503);
  process.env.DISPUTES_TEST_ENABLED = 'true';
  for (const model of [Dispute, DisputeEvent, DisputeStep, DisputeInspection]) {
    await model.createCollection();
    if (model !== DisputeStep) await model.createIndexes();
  }
  await db.createCollection('testDisputeGuards');
  const insert = (table, data) => db.collection(table).insertOne(data);
  const update = (table, id, fields) => db.collection(table).updateOne({ _id: oidFrom(id) }, { $set: fields });
  function oidFrom(id) { return new mongoose.Types.ObjectId(String(id)); }
  const expiresAt = new Date(Date.now() + 1800000);
  async function login(adminId) {
    const sessionId = oid();
    await insert('adminSessions', { _id: sessionId, adminId: oidFrom(adminId), expiresAt, revokedAt: null });
    return { admin: { id: String(adminId) }, sessionId: String(sessionId) };
  }
  async function admin(role, permission = true, canAssign = false) {
    const _id = oid();
    await insert('admins', { _id, status: 'active', role });
    if (permission) await insert('testDisputeGrants', { _id, enabled: true, role, permission: 'disputes:manage', canAssign });
    return login(_id);
  }
  async function account(userId, role) {
    const sessionId = oid();
    await insert('users', { _id: userId, accountStatus: 'active', emailVerifiedAt: new Date(), role });
    await insert('authSessions', { _id: sessionId, userId, expiresAt, revokedAt: null });
    return { scope: 'account', userId: String(userId), sessionId: String(sessionId) };
  }
  const { host, booking, session, charger, initial, final } = sessionReviewFixture();
  for (const [table, record] of [['hosts', host], ['bookings', booking], ['chargingSessions', session],
    ['chargers', charger], ['meterReadings', initial], ['meterReadings', final]]) await insert(table, record);
  await insert('paymentSettlementJournal', { bookingId: booking._id, marker: 'untouched' });
  const driver = await account(booking.driverId, 'driver');
  const owner = await account(host.userId, 'verified_host');
  const privateText = 'Synthetic private case text';
  const open = (category, auth = driver) => openTestCase(auth, booking._id, { category, description: privateText, requestId: key() });
  const { id } = await open('billing');
  const other = await open('conduct', owner);
  const admins = [await admin('support_admin'), await admin('operations_admin')];
  const supervisor = await admin('super_admin', true, true);
  const denied = await admin('super_admin', false);
  const analyst = await admin('analyst');
  const snapshot = async () => {
    const map = {};
    for (const table of ['disputes','disputeEvents','paymentSettlementJournal','bookings','chargingSessions',
      'meterReadings','bookingSlots','chargers','reviews','invoices','paymentCheckouts','paymentEvents']) {
      map[table] = await db.collection(table).find().sort({ _id: 1 }).toArray();
    }
    return map;
  };
  const original = await snapshot();
  stage = 'index, role and receipt checks';
  await rejects(summary(supervisor, id), 503);
  await DisputeStep.createIndexes();
  await rejects(summary(analyst, id), 403);
  await rejects(summary(denied, id), 403);
  await rejects(summary(driver, id), 401);
  await rejects(summary({ ...supervisor, sessionId: admins[0].sessionId }, id), 401);
  await rejects(status(owner, id), 404);
  await rejects(status(driver, other.id), 404);
  assert.deepEqual(await status(driver, id), { id, status: 'opened', revision: 1, outcome: null });
  assert.deepEqual(await summary(supervisor, id), { id, status: 'opened', revision: 1,
    outcome: null, assignedToMe: false, kind: 'dispute', category: 'billing' });
  await rejects(inspect(supervisor, id, 1), 409);
  const assign = (revision, target) => command('assign', revision, { assigneeId: target.admin.id });
  await rejects(change(admins[0], id, assign(1, admins[1])), 403);
  await rejects(change(supervisor, id, assign(1, denied)), 403);
  assert.equal(await DisputeStep.countDocuments(), 0);
  console.log('PASS: Required indexes, explicit admin grants, eligible targets and reporter isolation');

  stage = 'competing claims and retries';
  const claims = admins.map(() => command('claim', 1));
  const race = await Promise.allSettled(admins.map((actor, i) => change(actor, id, claims[i])));
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
  const winner = race.findIndex(r => r.status === 'fulfilled');
  assert.equal(race[1 - winner].reason.status, 409);
  const handler = admins[winner], next = admins[1 - winner];
  assert.deepEqual(await change(handler, id, claims[winner]), {
    id, revision: 2, status: 'assigned', outcome: null, replayed: true
  });
  await rejects(change(handler, other.id, claims[winner]), 409);
  await rejects(change(handler, id, { ...claims[winner], revision: 2 }), 409);
  await rejects(change(next, id, command('investigate', 2)), 403);
  await rejects(change(handler, id, resolve(2)), 409);
  const begin = command('investigate', 2);
  const attempts = await Promise.all([change(handler, id, begin), change(handler, id, begin)]);
  assert.deepEqual(attempts.map(r => r.replayed).sort(), [false, true]);
  assert.equal((await summary(handler, id)).assignedToMe, true);
  console.log('PASS: One claimant, exact retry receipts and conflict rejection');

  stage = 'inspection binding and reassignment';
  await rejects(change(handler, id, resolve(3)), 409);
  await rejects(inspect(next, id, 3), 403);
  await rejects(inspect(handler, id, 2), 409);
  assert.equal(await DisputeInspection.countDocuments(), 0);
  const view = await inspect(handler, id, 3);
  assert.deepEqual(view, { id, category: 'billing', revision: 3, status: 'investigating', outcome: null, description: privateText });
  const newLogin = await login(handler.admin.id);
  await rejects(change(newLogin, id, resolve(3)), 409);
  await update('testDisputeGrants', handler.admin.id, { enabled: false });
  await rejects(change(handler, id, resolve(3)), 403);
  await rejects(inspect(handler, id, 3), 403);
  const moved = await change(supervisor, id, assign(3, next));
  assert.equal(moved.status, 'assigned');
  await update('testDisputeGrants', handler.admin.id, { enabled: true });
  await rejects(change(handler, id, resolve(3)), 409);
  await change(next, id, command('investigate', 4));
  await rejects(inspect(handler, id, 5), 403);
  await rejects(change(next, id, resolve(5)), 409);
  await inspect(next, id, 5);
  // Backdate this one synthetic entry to verify expiry without sleeping.
  await DisputeInspection.collection.updateOne({ revision: 5 }, { $set: { createdAt: new Date(0) } });
  await rejects(change(next, id, resolve(5)), 409);
  console.log('PASS: Login-bound inspection, grant revocation, handoff, stale revision and expiry');

  stage = 'rollback and resolution';
  async function rollback(model, task) {
    const create = model.create;
    let reached = false;
    try {
      model.create = async function (...args) {
        await create.apply(this, args);
        reached = true;
        throw new Error('Forced post-write abort');
      };
      await rejects(task(), 503);
    } finally { model.create = create; }
    assert.ok(reached);
  }
  await rollback(DisputeInspection, () => inspect(next, id, 5));
  assert.equal(await DisputeInspection.countDocuments(), 2);
  await rejects(change(next, id, resolve(5)), 409);
  await inspect(next, id, 5);
  const decisions = [resolve(5), { ...resolve(5), outcome: 'inconclusive' }];
  await rollback(DisputeStep, () => change(next, id, decisions[0]));
  assert.equal(await DisputeStep.countDocuments(), 4);
  assert.equal((await status(driver, id)).status, 'investigating');
  const results = await Promise.allSettled(decisions.map(body => change(next, id, body)));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const accepted = results.findIndex(r => r.status === 'fulfilled');
  assert.equal(results[1 - accepted].reason.status, 409);
  const acceptedBody = decisions[accepted];
  const closed = { id, status: 'resolved', revision: 6, outcome: acceptedBody.outcome };
  assert.deepEqual(await status(driver, id), closed);
  assert.deepEqual(await change(next, id, acceptedBody), { ...closed, replayed: true });
  await rejects(change(next, id, { ...acceptedBody, finding: 'Different finding' }), 409);
  await rejects(change(supervisor, id, assign(6, handler)), 409);
  await rejects(inspect(next, id, 6), 409);
  assert.equal((await getTestCaseReceipt(driver, id)).status, 'opened');
  const steps = await DisputeStep.find({ caseId: id }).sort({ revision: 1 }).lean();
  assert.deepEqual(steps.map(s => s.action), ['claim','investigate','assign','investigate','resolve']);
  assert.deepEqual(steps.map(s => s.revision), [2,3,4,5,6]);
  assert.ok(steps.every(s => !('requestId' in s) && !('finding' in s)));
  const last = await DisputeStep.findById(steps.at(-1)._id).select('+requestId +finding').lean();
  assert.equal(last.finding, acceptedBody.finding);
  assert.ok(await DisputeInspection.exists({ _id: last.inspectionId, caseId: id,
    actorId: next.admin.id, loginId: next.sessionId, revision: 5 }));
  await assert.rejects(DisputeStep.collection.insertOne({ ...last, _id: oid(), requestId: key() }), { code: 11000 });
  await assert.rejects(DisputeStep.collection.insertOne({ ...last, _id: oid(), revision: 7 }), { code: 11000 });
  assert.deepEqual(await snapshot(), original);
  console.log('PASS: Inspection and decision rollback, single resolution, audit linkage and unchanged source records');

  stage = 'report handling and competing handoff';
  await update('testDisputeGrants', supervisor.admin.id, { canAssign: false });
  await rejects(change(supervisor, other.id, assign(1, handler)), 403);
  await update('testDisputeGrants', supervisor.admin.id, { canAssign: true });
  await change(supervisor, other.id, assign(1, handler));
  await change(handler, other.id, command('investigate', 2));
  await inspect(handler, other.id, 3);
  const conflict = await Promise.allSettled([
    change(handler, other.id, resolve(3)), change(supervisor, other.id, assign(3, next))
  ]);
  assert.equal(conflict.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(conflict.find(item => item.status === 'rejected').reason.status, 409);
  const current = await status(owner, other.id);
  assert.equal(current.revision, 4);
  if (conflict[0].status === 'fulfilled') {
    assert.equal(current.status, 'resolved');
    assert.equal(current.outcome, 'upheld');
  } else {
    assert.equal(current.status, 'assigned');
    assert.equal(current.outcome, null);
    await rejects(inspect(handler, other.id, 4), 409);
    assert.equal((await summary(next, other.id)).assignedToMe, true);
  }
  assert.deepEqual(await status(driver, id), closed);
  assert.deepEqual(await snapshot(), original);
  console.log('PASS: Supervisor grant, report assignment and competing handoff versus resolution');

  stage = 'session revocation';
  await update('adminSessions', next.sessionId, { revokedAt: new Date() });
  await rejects(change(next, id, acceptedBody), 401);
  await update('adminSessions', supervisor.sessionId, { expiresAt: new Date(0) });
  await rejects(summary(supervisor, id), 401);
  await update('admins', handler.admin.id, { status: 'suspended' });
  await rejects(summary(handler, id), 403);
  await update('authSessions', driver.sessionId, { revokedAt: new Date() });
  await rejects(status(driver, id), 401);
  delete process.env.DISPUTES_TEST_ENABLED;
  await rejects(status(owner, other.id), 503);
  console.log('PASS: Revoked and expired sessions, suspended admin and runtime deactivation');
} catch (error) {
  console.error('FAIL: Dispute lifecycle at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      assert.equal(owned.databaseName, name);
      assert.match(name, /^wh_test_disputes_[a-f0-9]{20}$/);
      assert.equal(await owned.dropDatabase(), true);
      console.log('PASS: Temporary dispute lifecycle database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
