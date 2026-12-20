import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import mongoose from 'mongoose';
import Admin from '../src/models/admin.model.js';
import Access from '../src/models/adminAuditAccess.model.js';
import { hashPassword } from '../src/utils/password.js';
import { newAdminToken, hashAdminToken, encryptTotpSecret, newTotpSecret, totpAtStep } from '../src/utils/adminSecurity.js';
import { initializeAdminIndexes, loginAdmin, getAdminSession, logoutAdmin } from '../src/services/adminAuth.service.js';
import { auditSources } from '../src/utils/adminAuditTimeline.js';
import { auditPath, adminLimit, bodyLimit } from '../src/utils/adminAuditApi.js';
import { createControlledAuditApp } from '../src/routes/adminAudit.routes.js';

const oid = () => new mongoose.Types.ObjectId();
const name = 'wh_test_audit_' + randomBytes(10).toString('hex');
const saved = new Map(['ADMIN_AUDIT_API_TEST_ENABLED','ADMIN_AUDIT_TEST_ENABLED','ADMIN_TOTP_ENCRYPTION_KEY']
  .map(key => [key,process.env[key]]));
let owned, server, stage = 'test replica set';
try {
  assert.equal(process.env.NODE_ENV,'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri,/^mongodb(\+srv)?:\/\//);
  process.env.ADMIN_TOTP_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  delete process.env.ADMIN_AUDIT_API_TEST_ENABLED;
  process.env.ADMIN_AUDIT_TEST_ENABLED = 'true';
  await mongoose.connect(uri, { dbName:name, autoIndex:false, autoCreate:false, serverSelectionTimeoutMS:15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName,name);
  assert.match(name,/^wh_test_audit_[a-f0-9]{20}$/);
  const hello = await db.command({ hello:1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly:true }).toArray()).length,0);
  owned = db;
  const table = key => db.collection(key);
  const sessions = table('adminSessions'), grants = table('testAuditGrants');
  const receipts = table('testAuditAccess');
  stage = 'switches and index';
  await assert.rejects(createControlledAuditApp(),{ status:503 });
  process.env.ADMIN_AUDIT_API_TEST_ENABLED = 'true';
  await db.createCollection('adminSessions');
  await assert.rejects(createControlledAuditApp(),{ status:503 });
  await initializeAdminIndexes();
  process.env.ADMIN_AUDIT_TEST_ENABLED = 'false';
  await assert.rejects(createControlledAuditApp(),{ status:503 });
  process.env.ADMIN_AUDIT_TEST_ENABLED = 'true';
  for (const key of Object.keys(auditSources)) if (key !== 'adminAuditLogs') await db.createCollection(key);
  await db.createCollection('testAuditGrants');
  await Access.createCollection();
  await Access.createIndexes();

  stage = 'login and isolated fixtures';
  const adminId = oid(), secret = newTotpSecret();
  const password = randomBytes(18).toString('hex'), email = 'reader@example.test';
  await Admin.create({ _id:adminId,name:'Test reader',role:'super_admin',email,
    passwordHash:await hashPassword(password),totpSecretEncrypted:encryptTotpSecret(secret,adminId) });
  const { token } = await loginAdmin({ email,password,otp:totpAtStep(secret,Math.floor(Date.now()/30000)) });
  const auth = await getAdminSession(token);
  assert.equal(auth.admin.id,String(adminId));
  const grant = id => grants.insertOne({ _id:id,role:'super_admin',enabled:true,permission:'audit:read' });
  async function extraSession(id) {
    const key = newAdminToken();
    await sessions.insertOne({ adminId:id,tokenHash:hashAdminToken(key),revokedAt:null,
      expiresAt:new Date(Date.now()+1800000) });
    return key;
  }
  async function extraAdmin(role) {
    const id = oid();
    await table('admins').insertOne({ _id:id,role,status:'active',email:String(id)+'@example.test' });
    await grant(id);
    return { id, token:await extraSession(id) };
  }
  const alternate = await extraSession(adminId), other = await extraAdmin('super_admin');
  const analyst = await extraAdmin('analyst'), limited = await extraAdmin('super_admin');
  const limitedSecond = await extraSession(limited.id);
  const actorId = oid(), loginId = oid(), reviewId = oid(), privateText = 'private-inspection';
  const createdAt = new Date(Date.now()-90000);
  await table('reviewInspections').insertMany(Array.from({ length:5 },() =>
    ({ actorId,loginId,reviewId,createdAt,reason:privateText })));
  await table('reviewEvents').insertOne({ actorType:'recipient',action:'report',createdAt,reason:privateText });
  await table('adminAuditLogs').insertOne({ adminId:actorId,sessionId:loginId,action:'host.suspend',
    targetType:'user',targetId:oid(),createdAt,reason:privateText });
  const app = await createControlledAuditApp();
  server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const port = server.address().port, origin = 'http://127.0.0.1:' + port;
  const hidden = [token,alternate,other.token,adminId,auth.sessionId,actorId,loginId,reviewId,email,privateText];
  async function call(expected, options = {}) {
    const body = options.raw ?? JSON.stringify(options.query ?? {});
    const headers = { 'Content-Type':'application/json','Content-Length':Buffer.byteLength(body),
      Origin:origin,'X-WattHood-Audit':'1',...options.headers };
    if (options.token !== null) headers.Authorization = 'Bearer ' + (options.token ?? token);
    const result = await new Promise((resolve,reject) => {
      const req = request({ hostname:'127.0.0.1',port,method:options.method ?? 'POST',
        path:options.path ?? auditPath,headers,agent:false }, res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { text += chunk; });
        res.on('error',reject);
        res.on('end',() => resolve({ status:res.statusCode,headers:res.headers,text }));
      });
      req.setTimeout(45000,() => req.destroy(new Error('Test request timed out')));
      req.on('error',reject);
      req.end(body);
    });
    assert.equal(result.status,expected);
    assert.equal(result.headers['cache-control'],'private, no-store');
    assert.equal(result.headers['cross-origin-resource-policy'],'same-origin');
    for (const key of ['access-control-allow-origin','set-cookie','x-powered-by','etag']) assert.equal(result.headers[key],undefined);
    for (const value of hidden) assert.ok(!result.text.includes(String(value)));
    const json = JSON.parse(result.text);
    assert.equal(json.success,expected === 200);
    assert.deepEqual(Object.keys(json).sort(),expected === 200 ? ['data','success'] : ['message','success']);
    if (expected === 429) assert.ok(Number(result.headers['retry-after']) > 0);
    return json.data;
  }

  stage = 'request boundary';
  await call(404,{ method:'GET' });
  await call(404,{ path:auditPath+'?limit=1' });
  await call(403,{ headers:{ Origin:'http://localhost:'+port } });
  await call(403,{ headers:{ 'X-WattHood-Audit':'0' } });
  await call(403,{ headers:{ 'X-Forwarded-For':'127.0.0.1' } });
  await call(415,{ headers:{ 'Content-Type':'text/plain' } });
  await call(413,{ raw:'x'.repeat(bodyLimit+1) });
  await call(401,{ token:null });
  await call(401,{ token:'ordinary.user.token' });
  await call(403,{ token:analyst.token });
  await call(403);
  await grant(adminId);
  await call(400,{ raw:'{' });
  await call(400,{ raw:'{"limit":2,"limit":4}' });
  await call(400,{ query:{ adminId:String(other.id) } });
  await call(400,{ query:{ area:'finance' } });
  assert.equal(await receipts.countDocuments(),0);
  console.log('PASS: Activation, session index, origin, JSON limits, admin authentication, permission and explicit grant');

  stage = 'page and signal isolation';
  const first = await call(200,{ query:{ hours:1,area:'reviews',limit:3 } });
  assert.equal(first.total,5);
  assert.equal(first.items.length,3);
  assert.ok(first.items.every(row => row.area === 'reviews' && row.rapidReadActor && row.action === 'review.inspect'));
  assert.deepEqual(first.signals,{ sensitiveReads:5,suspensions:1,rapidReadActors:1 });
  const cursor = first.nextCursor;
  assert.ok(cursor);
  const next = { query:{ cursor } };
  await call(400,{ ...next,token:alternate });
  await call(400,{ ...next,token:other.token });
  await call(400,{ query:{ cursor,limit:2 } });
  await call(400,{ query:{ cursor:(cursor[0] === 'A' ? 'B' : 'A')+cursor.slice(1) } });
  await grants.updateOne({ _id:adminId },{ $set:{ enabled:false } });
  await call(403,next);
  await grants.updateOne({ _id:adminId },{ $set:{ enabled:true } });
  const second = await call(200,next);
  assert.equal(second.nextCursor,null);
  assert.equal(second.until,first.until);
  assert.equal(new Set([...first.items,...second.items].map(row => row.event)).size,5);
  assert.equal(await receipts.countDocuments({ adminId,sessionId:auth.sessionId,continued:true,returned:2 }),1);
  await table('reviewInspections').insertOne({ actorId,loginId,reviewId,createdAt });
  await call(409,next);
  assert.equal(await receipts.countDocuments(),2);
  console.log('PASS: Masked pages, cross-area signals, login-bound cursors, grant revocation, backfills and receipts');

  stage = 'index loss, rollback and recovery';
  await sessions.dropIndex('tokenHash_1');
  await call(503);
  await sessions.createIndex({ tokenHash:1 },{ unique:true });
  await receipts.dropIndex('audit_reader_time');
  await call(503);
  await Access.createIndexes();
  const filter = { query:{ area:'access' } };
  await receipts.createIndex({ sessionId:1 },{ unique:true,partialFilterExpression:{ area:'access' },name:'fixture_conflict' });
  assert.equal((await call(200,filter)).total,1);
  await call(503,filter);
  assert.equal(await receipts.countDocuments(),3);
  await receipts.dropIndex('fixture_conflict');
  assert.equal((await call(200)).total,8);
  console.log('PASS: Missing indexes and failed receipt prevent disclosure, recovery restores access');

  stage = 'per-admin rate limit';
  for (let i=0;i<adminLimit;i++) await call(400,{ token:limited.token,raw:'[]' });
  await call(429,{ token:limitedSecond });
  await call(200,{ token:other.token });
  assert.equal(await receipts.countDocuments({ adminId:limited.id }),0);
  assert.equal(await receipts.countDocuments(),5);
  stage = 'logout and shutdown';
  await logoutAdmin(adminId,auth.sessionId);
  await call(401);
  await table('admins').updateOne({ _id:adminId },{ $set:{ status:'suspended' } });
  await call(401,{ token:alternate });
  process.env.ADMIN_AUDIT_API_TEST_ENABLED = 'false';
  await call(404,{ token:other.token });
  process.env.ADMIN_AUDIT_API_TEST_ENABLED = 'true';
  process.env.ADMIN_AUDIT_TEST_ENABLED = 'false';
  await call(404,{ token:other.token });
  assert.equal(await receipts.countDocuments(),5);
  console.log('PASS: Shared account limit, independent readers, logout, suspension and runtime deactivation');
} catch (error) {
  const line = /verify-admin-audit-api-db\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  const status = Number.isSafeInteger(error?.status) ? ' status=' + error.status : '';
  const code = Number.isSafeInteger(error?.code) ? ' dbCode=' + error.code : '';
  const mismatch = Number.isSafeInteger(error?.actual) && Number.isSafeInteger(error?.expected)
    ? ' expected=' + error.expected + ' actual=' + error.actual : '';
  console.error('FAIL: Audit HTTP at ' + stage + (line ? ' line ' + line : '') + status + code + mismatch);
  process.exitCode = 1;
} finally {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  try {
    if (owned) {
      assert.equal(owned,mongoose.connection.db);
      assert.equal(owned.databaseName,name);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary audit HTTP database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally {
    for (const [key,value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await mongoose.disconnect();
  }
}
