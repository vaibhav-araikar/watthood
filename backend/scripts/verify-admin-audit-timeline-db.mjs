import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import Admin from '../src/models/admin.model.js';
import Access from '../src/models/adminAuditAccess.model.js';
import { hashPassword } from '../src/utils/password.js';
import { encryptTotpSecret, newTotpSecret, totpAtStep } from '../src/utils/adminSecurity.js';
import { initializeAdminIndexes, loginAdmin, getAdminSession, logoutAdmin } from '../src/services/adminAuth.service.js';
import { getTestAuditTimeline as read } from '../src/services/adminAuditTimeline.service.js';
import { auditSources, sourceLimit } from '../src/utils/adminAuditTimeline.js';

const oid = () => new mongoose.Types.ObjectId();
const dbName = 'wh_test_audit_' + randomBytes(10).toString('hex');
const old = new Map(['ADMIN_AUDIT_TEST_ENABLED','ADMIN_TOTP_ENCRYPTION_KEY'].map(k => [k,process.env[k]]));
let owned, stage = 'replica set';
async function denied(status, auth, query) {
  await assert.rejects(read(auth, query), error => error.status === status && error.message === 'Audit timeline unavailable');
}

try {
  assert.equal(process.env.NODE_ENV,'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  delete process.env.ADMIN_AUDIT_TEST_ENABLED;
  process.env.ADMIN_TOTP_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  await mongoose.connect(uri, { dbName, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName,dbName);
  assert.match(dbName,/^wh_test_audit_[0-9a-f]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length,0);
  owned = db;
  const table = name => db.collection(name);
  const grants = table('testAuditGrants'), sessions = table('adminSessions'), access = table('testAuditAccess');
  stage = 'synthetic administrator login';
  await initializeAdminIndexes();
  const adminId = oid(), secret = newTotpSecret();
  const email = 'audit@example.test', password = randomBytes(18).toString('hex');
  await Admin.create({ _id: adminId, name: 'Synthetic reader', role: 'super_admin', email,
    passwordHash: await hashPassword(password), totpSecretEncrypted: encryptTotpSecret(secret,adminId) });
  const login = await loginAdmin({ email,password,otp: totpAtStep(secret, Math.floor(Date.now() / 30000)) });
  const auth = await getAdminSession(login.token);
  assert.equal(auth.admin.id, String(adminId));
  stage = 'provisioning and grants';
  await denied(503,auth);
  process.env.ADMIN_AUDIT_TEST_ENABLED = 'true';
  await denied(503,auth);
  for (const name of Object.keys(auditSources)) if (name !== 'adminAuditLogs') await db.createCollection(name);
  await db.createCollection('testAuditGrants');
  await Access.createCollection();
  await denied(503,auth);
  await Access.createIndexes();
  await denied(401,null);
  await denied(401,{ ...auth, sessionId: oid() });
  await denied(403,auth);
  const grant = { _id: adminId, enabled: true, permission: 'audit:read', role: 'super_admin' };
  await grants.insertOne({ ...grant, enabled: [true] });
  await denied(403,auth);
  const change = (collection, id, fields) => table(collection).updateOne({ _id: id }, { $set: fields });
  await change('testAuditGrants',adminId,{ enabled: true, role: 'analyst' });
  await denied(403,auth);
  await change('admins',adminId,{ role: 'analyst' });
  await denied(403,auth);
  await change('testAuditGrants',adminId,{ role: 'super_admin' });
  await change('admins',adminId,{ role: 'super_admin', status: 'suspended' });
  await denied(403,auth);
  await change('admins',adminId,{ status: 'active' });
  await denied(400,auth,{ actor: adminId });
  assert.equal(await access.countDocuments(),0);
  console.log('PASS: Authenticated admin login, activation, collections, index, exact role, grant and account checks');

  stage = 'eight synthetic sources';
  const actorId = oid(), loginId = oid(), reviewId = oid(), caseId = oid();
  const createdAt = new Date(Date.now() - 60000);
  const shared = { actorId, loginId, createdAt };
  const privateText = 'private-fixture-material';
  await table('adminAuditLogs').insertMany([
    { adminId: actorId, sessionId: loginId, createdAt, action: 'host.suspend', targetType: 'user', targetId: oid(), reason: privateText },
    { adminId: actorId, sessionId: loginId, createdAt, action: 'charger.evidence_view', targetType: 'charger',
      targetId: oid(), verificationReference: privateText }
  ]);
  await table('reviewEvents').insertMany([
    { ...shared, reviewId, actorType: 'admin', action: 'publish', reason: privateText },
    { ...shared, reviewId, actorType: 'recipient', action: 'report', reason: privateText }
  ]);
  await table('reviewInspections').insertOne({ ...shared, reviewId });
  await table('disputeSteps').insertOne({ ...shared, caseId, action: 'resolve', finding: privateText });
  await table('disputeInspections').insertOne({ ...shared, caseId });
  await table('disputeInvitations').insertOne({ ...shared, caseId, participantId: oid() });
  await table('disputeEvidenceAccess').insertMany([1,2].map(() =>
    ({ ...shared, caseId, responseId: oid(), contentHash: privateText })));
  await table('testAnalyticsAccess').insertOne({ adminId: actorId, sessionId: loginId, action: 'analytics.finance.read', asOf: createdAt });
  async function originals() {
    const rows = {};
    for (const source of Object.keys(auditSources)) rows[source] = await table(source).find().sort({ _id: 1 }).toArray();
    return rows;
  }
  const original = await originals();
  stage = 'concurrent timeline reads';
  const [all, first] = await Promise.all([read(auth),read(auth,{ limit: 3 })]);
  assert.equal(all.total,11);
  assert.equal(all.items[0].action,'admin.login');
  assert.deepEqual(all.signals,{ sensitiveReads: 5, rapidReadActors: 1, suspensions: 1 });
  assert.equal(all.items.filter(r => r.rapidReadActor).length,10);
  assert.equal(new Set(all.items.map(row => row.event)).size,11);
  assert.deepEqual([...new Set(all.items.map(row => row.area))].sort(),
    ['access','accounts','analytics','chargers','disputes','reviews']);
  assert.equal(await access.countDocuments(),2);
  const visible = JSON.stringify([all,first]);
  for (const value of [adminId,auth.sessionId,login.token,actorId,loginId,caseId,reviewId,privateText,email]) {
    assert.ok(!visible.includes(String(value)));
  }
  const items = [...first.items];
  let cursor = first.nextCursor;
  while (cursor) {
    const result = await read(auth,{ cursor });
    items.push(...result.items);
    cursor = result.nextCursor;
    assert.ok(items.length <= all.total);
  }
  assert.deepEqual(items, all.items);
  assert.deepEqual(await originals(),original);
  console.log('PASS: Eight sources, private references, participant exclusion, monitoring and equal-time pagination');

  stage = 'continuation isolation and snapshot drift';
  const other = oid();
  await sessions.insertOne({ _id: other, adminId, revokedAt: null, tokenHash: randomBytes(32).toString('hex'),
    expiresAt: new Date(Date.now() + 300000) });
  await denied(400,{ ...auth,sessionId: other },{ cursor: first.nextCursor });
  await change('adminSessions',other,{ expiresAt: new Date(0) });
  await denied(401,{ ...auth,sessionId: other });
  await change('testAuditGrants',adminId,{ enabled: false });
  await denied(403,auth,{ cursor: first.nextCursor });
  await change('testAuditGrants',adminId,{ enabled: true });
  const backfill = await table('reviewInspections').insertOne({ ...shared, reviewId: oid() });
  await denied(409,auth,{ cursor: first.nextCursor });
  await table('reviewInspections').deleteOne({ _id: backfill.insertedId });
  const oversized = table('testAnalyticsAccess');
  await oversized.insertMany(Array.from({ length: sourceLimit }, () => ({
    adminId: actorId, sessionId: loginId, action: 'analytics.overview.read', asOf: createdAt, filler: true
  })));
  await denied(409,auth);
  await oversized.deleteMany({ filler: true });
  assert.equal(await access.countDocuments(),5);
  console.log('PASS: Bound cursors, expired login, revoked grant, backfill detection and source limit');

  stage = 'reader audit rollback';
  const request = () => read(auth,{ area: 'analytics' });
  assert.equal((await request()).total,1);
  const index = await access.createIndex({ sessionId: 1 }, {
    unique: true, partialFilterExpression: { area: 'analytics' }, name: 'force_test_read_failure'
  });
  async function snapshot() {
    return [await table('admins').findOne({ _id: adminId }), await sessions.findOne({ _id: auth.sessionId }),
      await grants.findOne({ _id: adminId }), await access.countDocuments()];
  }
  const before = await snapshot();
  await denied(503,auth,{ area: 'analytics' });
  assert.deepEqual(await snapshot(),before);
  await access.dropIndex(index);
  assert.equal((await request()).total,1);
  await assert.rejects(Access.updateMany({}, { $set: { returned: 0 } }), /append-only/);
  await assert.rejects(Access.deleteMany({}), /append-only/);
  assert.equal(await access.countDocuments(),7);
  for (const record of await access.find().toArray()) {
    assert.deepEqual(Object.keys(record).sort(), ['_id','action','adminId','area','continued','createdAt','hours','returned','sessionId']);
    assert.equal(record.action,'audit.timeline.read');
  }
  assert.deepEqual(await originals(), original);
  stage = 'logout and shutdown';
  await logoutAdmin(adminId, auth.sessionId);
  await denied(401,auth);
  delete process.env.ADMIN_AUDIT_TEST_ENABLED;
  await denied(503,auth);
  assert.equal(await access.countDocuments(),7);
  console.log('PASS: Forced audit rollback, recovery, append-only read receipts, unchanged sources, logout and deactivation');
} catch (error) {
  const line = /verify-admin-audit-timeline-db\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  const code = Number.isSafeInteger(error?.code) ? ' dbCode=' + error.code : '';
  const status = Number.isSafeInteger(error?.status) ? ' status=' + error.status : '';
  console.error('FAIL: Audit timeline at ' + stage + (line ? ' line ' + line : '') + status + code);
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      assert.equal(owned, mongoose.connection.db);
      assert.equal(owned.databaseName, dbName);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary audit timeline database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + dbName);
    process.exitCode = 1;
  } finally {
    for (const [key,value] of old) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await mongoose.disconnect();
  }
}
