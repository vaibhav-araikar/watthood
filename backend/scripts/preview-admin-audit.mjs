import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { createInterface } from 'node:readline';
import { basename,resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { path,parsePage,queryFor } from '../../admin/src/audit/auditDashboard.js';
import mongoose from 'mongoose';
import Admin from '../src/models/admin.model.js';
import Access from '../src/models/adminAuditAccess.model.js';
import { hashPassword } from '../src/utils/password.js';
import { encryptTotpSecret, newTotpSecret, totpAtStep } from '../src/utils/adminSecurity.js';
import { initializeAdminIndexes, loginAdmin, getAdminSession, logoutAdmin } from '../src/services/adminAuth.service.js';
import { auditSources } from '../src/utils/adminAuditTimeline.js';
import { auditPath, requestStatus } from '../src/utils/adminAuditApi.js';
import { createControlledAuditApp } from '../src/routes/adminAudit.routes.js';

const oid = () => new mongoose.Types.ObjectId();
const name = 'wh_test_audit_' + randomBytes(10).toString('hex');
const saved = new Map(['ADMIN_AUDIT_API_TEST_ENABLED','ADMIN_AUDIT_TEST_ENABLED','ADMIN_TOTP_ENCRYPTION_KEY']
  .map(key => [key,process.env[key]]));
let owned, server, stage = 'test replica set';
try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.equal(path,auditPath);
  const directory = resolve(process.argv[2] ?? '.');
  assert.match(basename(directory),/^WattHood-AuditUI-[a-f0-9-]{36}$/i);
  const html = await readFile(resolve(directory,'index.html'),'utf8');
  assert.match(html,/id="root"/);
  const files = [...html.matchAll(/(?:src|href)="(\/assets\/[\w-]+\.(?:css|js))"/g)].map(m => m[1]);
  assert.ok(files.length >= 2);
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
  const grants = table('testAuditGrants');
  const receipts = table('testAuditAccess');
  process.env.ADMIN_AUDIT_API_TEST_ENABLED = 'true';
  await initializeAdminIndexes();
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
  await grant(adminId);
  const actors = Array.from({ length:4 },() => ({ actorId:oid(),loginId:oid() }));
  const now = Date.now(), privateText = 'hidden-preview-text';
  const fixtures = [
    [2,1,'charger.approve'], [4,0,'dispute.evidence_view'], [5,2,'host.suspend'],
    [6,0,'review.inspect'], [7,3,'analytics.finance.read'], [8,0,'dispute.inspect'],
    [10,0,'charger.evidence_view'], [11,0,'review.inspect'], [14,2,'admin.logout'],
    [18,1,'dispute.resolve'], [39,2,'user.reactivate'], [50,1,'dispute.invite'],
    [70,2,'review.publish'], [92,3,'charger.suspend'], [123,1,'analytics.overview.read'],
    [143,1,'dispute.claim'], [205,2,'review.remove'], [390,2,'charger.reopen'],
    [810,3,'review.inspect'], [990,1,'dispute.inspect'], [1200,1,'charger.reject'],
    [1550,3,'user.suspend'], [1750,1,'review.restore'], [3200,2,'charger.approve'],
    [4300,3,'analytics.finance.read'], [7110,2,'dispute.assign']
  ];
  const batches = new Map();
  for (const [minutes,index,action] of fixtures) {
    const { actorId,loginId } = actors[index];
    const createdAt = new Date(now-minutes*60000);
    const person = { actorId,loginId,createdAt };
    const [area,verb] = action.split('.');
    let collection, record;
    if (area === 'analytics') {
      collection = 'testAnalyticsAccess';
      record = { adminId:actorId,sessionId:loginId,action,asOf:createdAt };
    } else if (area === 'review') {
      collection = verb === 'inspect' ? 'reviewInspections' : 'reviewEvents';
      record = { ...person,reviewId:oid(),actorType:'admin',action:verb };
    } else if (area === 'dispute') {
      collection = { inspect:'disputeInspections',invite:'disputeInvitations',
        evidence_view:'disputeEvidenceAccess' }[verb] ?? 'disputeSteps';
      record = { ...person,caseId:oid(),action:verb };
    } else {
      collection = 'adminAuditLogs';
      record = { adminId:actorId,sessionId:loginId,createdAt,action };
      if (area !== 'admin') Object.assign(record,{ targetType:area === 'charger' ? 'charger' : 'user',targetId:oid() });
    }
    if (!batches.has(collection)) batches.set(collection,[]);
    batches.get(collection).push({ ...record,reason:privateText });
  }
  for (const [collection,records] of batches) await table(collection).insertMany(records);

  stage = 'isolated listener';
  const api = await createControlledAuditApp();
  const key = randomBytes(32).toString('hex');
  let origin,stopping = false;
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.use((req,res,next) => {
    res.set({ 'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
      'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" });
    if (stopping || req.socket.remoteAddress !== '127.0.0.1' || 'http://'+req.headers.host !== origin ||
        (req.headers.origin !== undefined && req.headers.origin !== origin)) return res.sendStatus(403);
    if (req.method === 'GET' && (req.originalUrl === '/' || files.includes(req.originalUrl))) return next();
    const status = requestStatus(req);
    if (status !== 200) return res.sendStatus(status);
    if (req.headers.authorization !== 'Bearer '+key) return res.sendStatus(401);
    // Substitute the synthetic login only after checking the disposable preview key.
    req.headers.authorization = 'Bearer '+token;
    return api(req,res,next);
  });
  app.use(express.static(directory,{ lastModified:false,cacheControl:false,etag:false,redirect:false }));
  app.use((_req,res) => res.sendStatus(404));
  app.use((_error,_req,res,_next) => res.sendStatus(503));
  server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  origin = 'http://127.0.0.1:'+server.address().port;
  stage = 'assets and access';
  for (const file of ['/',...files]) {
    const response = await fetch(origin+file);
    assert.equal(response.status,200);
    const content = await response.text();
    assert.ok(!content.includes(key) && !content.includes(token));
  }
  async function read(state, expected=200, changes={}) {
    const headers = { Authorization:'Bearer '+key,Origin:origin,'X-WattHood-Audit':'1',
      'Content-Type':'application/json',...changes };
    const response = await fetch(origin+path,{ method:'POST',headers,body:JSON.stringify(queryFor(state)),
      redirect:'error',signal:AbortSignal.timeout(45000) });
    assert.equal(response.status,expected);
    assert.match(response.headers.get('cache-control'),/no-store/);
    const text = await response.text();
    for (const value of [key,token,email,adminId,auth.sessionId,privateText,...actors.flatMap(a => Object.values(a))]) {
      assert.ok(!text.includes(String(value)));
    }
    if (expected === 200) return parsePage(JSON.parse(text),state);
  }
  const first = { area:'all',hours:24,cursors:[] };
  await read(first,401,{ Authorization:'Bearer '+token });
  await read(first,403,{ Origin:'https://example.invalid' });
  assert.equal(await receipts.countDocuments(),0);
  console.log('PASS: Isolated audit assets, origin and preview credential checks');
  stage = 'timeline and pagination';
  const page = await read(first);
  assert.equal(page.total,22);
  assert.equal(page.rapidReadActors,1);
  assert.equal(page.sensitiveReads,7);
  assert.equal(page.suspensions,2);
  const ids = page.items.map(r => r.event);
  const state = { ...first,snapshot:page.snapshot,cursors:[] };
  let cursor = page.nextCursor;
  while (cursor) {
    state.cursors.push(cursor);
    const part = await read(state);
    ids.push(...part.items.map(r => r.event));
    cursor = part.nextCursor;
  }
  assert.equal(new Set(ids).size,22);
  assert.equal(ids.length,22);
  const reviews = await read({ ...first,area:'reviews' });
  assert.equal(reviews.total,5);
  assert.equal(reviews.sensitiveReads,page.sensitiveReads);
  assert.equal((await read({ ...first,hours:168 })).total,27);
  assert.equal((await read({ ...first,hours:1 })).total,13);
  assert.equal(await receipts.countDocuments({ adminId }),6);
  console.log('PASS: Three pages, area filters, time windows, security signals and six read receipts');
  if (process.argv[3] === '--browser') {
    stage = 'browser';
    console.log('Private preview link (do not share): '+origin+'/#'+key);
    console.log('Check filters, page controls, event details and lock. Press Enter when finished. Preview closes after 20 minutes.');
    const input = createInterface({ input:process.stdin,output:process.stdout });
    const timer = setTimeout(() => input.close(),1200000);
    input.once('line',() => input.close());
    await once(input,'close');
    clearTimeout(timer);
  }
  stopping = true;
  await logoutAdmin(adminId,auth.sessionId);
  assert.equal(await getAdminSession(token),null);
  console.log('PASS: Synthetic preview session revoked');
} catch (error) {
  const line = /preview-admin-audit\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  const status = Number.isSafeInteger(error?.status) ? ' status=' + error.status : '';
  const code = Number.isSafeInteger(error?.code) ? ' dbCode=' + error.code : '';
  const mismatch = Number.isSafeInteger(error?.actual) && Number.isSafeInteger(error?.expected)
    ? ' expected=' + error.expected + ' actual=' + error.actual : '';
  console.error('FAIL: Audit dashboard at ' + stage + (line ? ' line ' + line : '') + status + code + mismatch);
  process.exitCode = 1;
} finally {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  try {
    if (owned) {
      assert.equal(owned,mongoose.connection.db);
      assert.equal(owned.databaseName,name);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary audit dashboard database removed');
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
