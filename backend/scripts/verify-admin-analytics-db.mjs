import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { getTestOperationsSnapshot as snapshot } from '../src/services/adminAnalytics.service.js';
import { sources, rowLimit } from '../src/utils/adminAnalytics.js';

const oid = () => new mongoose.Types.ObjectId();
const name = 'wh_test_analytics_' + randomBytes(10).toString('hex');
const saved = process.env.ADMIN_ANALYTICS_TEST_ENABLED;
function diagnostic(error) {
  const label = typeof error?.check === 'string' && /^[a-zA-Z-]{1,40}$/.test(error.check) ? error.check : 'unexpected';
  const status = Number.isInteger(error?.status) ? error.status : 'none';
  const code = Number.isInteger(error?.dbCode) ? error.dbCode : error?.code;
  return 'status=' + status + ', check=' + label + (Number.isSafeInteger(code) ? ', dbCode=' + code : '');
}

async function denied(label, who, status, check, dbCode) {
  stage = label;
  let failure;
  try { await snapshot(who); }
  catch (error) { failure = error; }
  if (!failure || failure.status !== status || failure.check !== check ||
      failure.message !== 'Analytics unavailable' || (dbCode !== undefined && failure.dbCode !== dbCode)) {
    stage += ' - expected status=' + status + ', check=' + check +
      (dbCode === undefined ? '' : ', dbCode=' + dbCode) +
      '. Received ' + (failure ? diagnostic(failure) : 'unexpected success');
    throw new Error('Unexpected analytics result');
  }
}
let stage = 'isolated replica set', owned;
try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  delete process.env.ADMIN_ANALYTICS_TEST_ENABLED;
  await mongoose.connect(uri, { dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_analytics_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  const table = collection => db.collection(collection);
  const insert = (collection, row) => table(collection).insertOne(row);
  const readAll = collection => table(collection).find().sort({ _id: 1 }).toArray();
  const audit = 'testAnalyticsAccess';
  async function identity(role) {
    const adminId = oid(), sessionId = oid();
    await insert('admins', { _id: adminId, role, status: 'active', email: 'private@example.test' });
    await insert('adminSessions', { _id: sessionId, adminId, expiresAt: new Date(Date.now() + 600000), revokedAt: null });
    await insert('testAnalyticsGrants', { _id: adminId, role, enabled: true, permission: 'analytics:read' });
    return { admin: { id: String(adminId) }, sessionId: String(sessionId) };
  }
  const adminKey = who => ({ _id: new mongoose.Types.ObjectId(who.admin.id) });
  const loginKey = who => ({ _id: new mongoose.Types.ObjectId(who.sessionId) });
  const analyst = await identity('analyst'), supervisor = await identity('super_admin');
  const support = await identity('support_admin'), operations = await identity('operations_admin');
  await denied('activation disabled', analyst, 503, 'activation');
  process.env.ADMIN_ANALYTICS_TEST_ENABLED = 'true';
  stage = 'provision analytics sources';
  for (const collection of Object.keys(sources)) await db.createCollection(collection);
  await denied('absent audit collection', analyst, 503, 'missing-collection');
  stage = 'provision audit collection';
  await db.createCollection(audit);
  await denied('missing identity', null, 401, 'identity');
  await denied('login belongs to a different admin', { ...analyst, sessionId: supervisor.sessionId }, 401, 'login');
  await denied('support role with forged claim', { ...support, admin: { ...support.admin, role: 'super_admin' } }, 403, 'permission');
  await denied('operations role', operations, 403, 'permission');
  stage = 'disable supervisor grant';
  await table('testAnalyticsGrants').updateOne(adminKey(supervisor), { $set: { enabled: false } });
  await denied('disabled supervisor grant', supervisor, 403, 'grant');
  stage = 'restore grant and suspend analyst';
  await table('testAnalyticsGrants').updateOne(adminKey(supervisor), { $set: { enabled: true } });
  await table('admins').updateOne(adminKey(analyst), { $set: { status: 'suspended' } });
  await denied('suspended analyst', analyst, 403, 'account');
  stage = 'restore analyst and check audit count';
  await table('admins').updateOne(adminKey(analyst), { $set: { status: 'active' } });
  assert.equal(await table(audit).countDocuments(), 0);
  stage = 'read authorized empty snapshot';
  const blank = await snapshot(analyst);
  stage = 'verify empty user count';
  assert.equal(blank.users.registered, 0);
  stage = 'verify seven empty day buckets';
  assert.equal(blank.daily.length, 7);
  console.log('PASS: Isolated activation, required collections, role and grant checks, session binding and empty snapshot');

  stage = 'cross-module synthetic data';
  const { booking, session, initial, final, host, charger } = sessionReviewFixture();
  const createdAt = new Date(+session.checkedInAt - 600000);
  const secret = 'fixture-private';
  await insert('users', { _id: host.userId, accountStatus: 'active', email: secret });
  await insert('users', { _id: booking.driverId, accountStatus: 'active', phone: secret });
  await insert('users', { accountStatus: 'suspended', passwordHash: secret });
  await insert('hosts', { ...host, address: secret });
  await insert('hosts', { status: 'pending_review' });
  await insert('chargers', { ...charger, status: 'approved', availabilityStatus: 'available', location: secret });
  await insert('chargers', { status: 'approved', availabilityStatus: 'available', archivedAt: new Date() });
  await insert('chargers', { status: 'pending_review', availabilityStatus: 'offline' });
  await insert('bookings', { ...booking, createdAt });
  await insert('chargingSessions', session);
  await table('meterReadings').insertMany([initial, final, { ...final, _id: oid(), verificationStatus: 'pending' }]);
  for (const status of ['cancelled','expired','rejected','requested','confirmed','no_show']) {
    await insert('bookings', { createdAt, status, chargerId: charger._id });
  }
  for (const status of ['in_progress','awaiting_final_verification','disputed']) {
    const bookingId = oid(), chargerId = oid();
    await insert('chargers', { _id: chargerId, status: 'approved', availabilityStatus: 'occupied' });
    await insert('bookings', { _id: bookingId, chargerId, createdAt, status: 'in_progress' });
    await insert('chargingSessions', { bookingId, chargerId, status });
  }
  const actorId = oid(), assigneeId = actorId;
  async function addCase(kind) {
    const caseId = oid();
    await insert('disputes', { _id: caseId, kind, reporterId: booking.driverId, description: secret });
    await insert('disputeEvents', { caseId, actorId: booking.driverId, action: 'opened', revision: 1 });
    return caseId;
  }
  const caseId = await addCase('dispute');
  await addCase('report');
  const step = { caseId, actorId, assigneeId };
  await table('disputeSteps').insertMany([
    { ...step, revision: 3, previous: 'assigned', action: 'investigate', status: 'investigating' },
    { ...step, revision: 2, previous: 'opened', action: 'claim', status: 'assigned' }
  ]);
  const before = {};
  for (const collection of Object.keys(sources)) before[collection] = await readAll(collection);
  stage = 'concurrent snapshots, totals and privacy';
  const [a, b] = await Promise.all([snapshot(analyst), snapshot(supervisor)]);
  assert.deepEqual({ ...a, asOf: b.asOf, daily: b.daily }, b);
  for (const view of [a, b]) {
    assert.doesNotMatch(JSON.stringify(view), /fixture-private|[a-f0-9]{24}|adminId|sessionId|description|finding|email|token|location/i);
    assert.deepEqual(view.users, { registered: 3, active: 2 });
    assert.deepEqual(view.hosts, { total: 2, approved: 1, pending: 1 });
    assert.deepEqual(view.chargers, { registered: 5, approved: 4, pending: 1, markedAvailable: 1 });
    assert.equal(view.bookings.total, 10);
    assert.deepEqual(view.bookings.byStatus, { completed: 1, in_progress: 3, requested: 1,
      confirmed: 1, cancelled: 1, expired: 1, rejected: 1, no_show: 1 });
    assert.deepEqual(view.charging, { active: 1, occupied: 3, completed: 1, energyWh: 3500 });
    assert.deepEqual(view.cases, { pendingDisputes: 1, pendingReports: 1, resolvedDisputes: 0, resolvedReports: 0 });
    assert.equal(view.daily.reduce((n, day) => n + day.energyWh, 0), 3500);
    assert.equal(view.daily.reduce((n, day) => n + day.bookingsCreated, 0), 10);
  }
  for (const collection of Object.keys(sources)) assert.deepEqual(await readAll(collection), before[collection]);
  const logs = await readAll(audit);
  assert.equal(logs.length, 3);
  for (const [who, result] of [[analyst, a], [supervisor, b]]) {
    const record = logs.find(r => String(r.adminId) === who.admin.id && r.asOf.toISOString() === result.asOf);
    assert.equal(String(record.sessionId), who.sessionId);
    assert.equal(record.action, 'analytics.overview.read');
    assert.deepEqual(Object.keys(record).sort(), ['_id','action','adminId','asOf','role','sessionId']);
  }
  console.log('PASS: Concurrent snapshots, exact operational totals, private output, separate access events and unchanged sources');

  stage = 'current case state, meter mismatch and limits';
  await insert('disputeSteps', { ...step, revision: 4, previous: 'investigating', action: 'resolve',
    status: 'resolved', outcome: 'upheld', finding: secret });
  const refreshed = await snapshot(analyst);
  assert.deepEqual(refreshed.cases, { pendingDisputes: 0, pendingReports: 1, resolvedDisputes: 1, resolvedReports: 0 });
  assert.ok(!JSON.stringify(refreshed).includes(secret));
  await table('meterReadings').updateOne({ _id: final._id }, { $inc: { readingWh: 1 } });
  await denied('meter delta mismatch', analyst, 409, 'reconciliation');
  stage = 'restore meter and seed row limit';
  await table('meterReadings').updateOne({ _id: final._id }, { $inc: { readingWh: -1 } });
  await table('users').insertMany(Array.from({ length: rowLimit }, () => ({ accountStatus: 'active', filler: true })));
  await denied('oversized user source', analyst, 409, 'row-limit');
  stage = 'remove row limit data';
  await table('users').deleteMany({ filler: true });
  assert.equal(await table(audit).countDocuments(), 4);
  console.log('PASS: Resolution updates pending counts, inconsistent meter evidence and oversized inputs suppress results');

  stage = 'install temporary audit constraint';
  // The supervisor already has one access row. A second insert must fail inside
  // the transaction. Only this disposable fixture receives the constraint.
  const indexName = await table(audit).createIndex({ sessionId: 1 }, {
    name: 'test_supervisor_audit_rollback', unique: true, partialFilterExpression: { role: 'super_admin' }
  });
  const guardState = async () => ({
    session: await table('adminSessions').findOne(loginKey(supervisor)),
    admin: await table('admins').findOne(adminKey(supervisor)),
    grant: await table('testAnalyticsGrants').findOne(adminKey(supervisor))
  });
  const guardBefore = await guardState();
  await denied('forced duplicate audit insert', supervisor, 503, 'audit-insert', 11000);
  stage = 'check audit rollback';
  assert.deepEqual(await guardState(), guardBefore);
  assert.equal(await table(audit).countDocuments(), 4);
  stage = 'remove temporary audit constraint';
  await table(audit).dropIndex(indexName);
  stage = 'confirm recovery for same supervisor';
  assert.equal((await snapshot(supervisor)).charging.energyWh, 3500);
  stage = 'revoke analyst login';
  await table('adminSessions').updateOne(loginKey(analyst), { $set: { revokedAt: new Date() } });
  await denied('revoked analyst login', analyst, 401, 'login');
  stage = 'expire supervisor login';
  await table('adminSessions').updateOne(loginKey(supervisor), { $set: { expiresAt: new Date(0) } });
  await denied('expired supervisor login', supervisor, 401, 'login');
  process.env.ADMIN_ANALYTICS_TEST_ENABLED = 'false';
  await denied('runtime deactivation', analyst, 503, 'activation');
  stage = 'final audit count';
  assert.equal(await table(audit).countDocuments(), 5);
  console.log('PASS: Failed audit rolls back access, recovery, revoked and expired sessions and runtime shutdown');
} catch (error) {
  const kind = error instanceof assert.AssertionError ? 'assertion' : 'operation';
  const detail = stage.includes('. Received ') ? '' : ' (' + kind + ', ' + diagnostic(error) + ')';
  console.error('FAIL: Analytics at ' + stage + detail);
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      assert.equal(owned.databaseName, name);
      assert.match(name, /^wh_test_analytics_[a-f0-9]{20}$/);
      assert.equal(await owned.dropDatabase(), true);
      console.log('PASS: Temporary analytics database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally {
    if (saved === undefined) delete process.env.ADMIN_ANALYTICS_TEST_ENABLED;
    else process.env.ADMIN_ANALYTICS_TEST_ENABLED = saved;
    await mongoose.disconnect();
  }
}
