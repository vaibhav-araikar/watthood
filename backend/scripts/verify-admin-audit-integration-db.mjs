import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import AdminLog from '../src/models/adminAuditLog.model.js';
import Access from '../src/models/adminAuditAccess.model.js';
import { ReviewEvent, ReviewInspection } from '../src/models/reviewModeration.model.js';
import { DisputeStep, DisputeInspection } from '../src/models/disputeLifecycle.model.js';
import { DisputeInvitation, DisputeEvidenceAccess } from '../src/models/disputeEvidence.model.js';
import { initializeAdminIndexes, logoutAdmin } from '../src/services/adminAuth.service.js';
import { newAdminToken, hashAdminToken } from '../src/utils/adminSecurity.js';
import { createControlledAuditApp } from '../src/routes/adminAudit.routes.js';
import { auditSources } from '../src/utils/adminAuditTimeline.js';
import { auditPath } from '../src/utils/adminAuditApi.js';
import { loadAudit, pageSize, safeMessage } from '../../admin/src/audit/auditDashboard.js';

const oid = () => new mongoose.Types.ObjectId();
const hex = n => randomBytes(n).toString('hex');
const dbName = 'wh_test_audit_' + hex(10);
const flags = ['ADMIN_AUDIT_TEST_ENABLED','ADMIN_AUDIT_API_TEST_ENABLED'];
const previous = flags.map(name => process.env[name]);
const transport = globalThis.fetch;
let owned,server,stage = 'test environment';
try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI,/^mongodb(\+srv)?:\/\//);
  for (const name of flags) delete process.env[name];
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{
    dbName,autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:15000
  });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName,dbName);
  assert.match(dbName,/^wh_test_audit_[a-f0-9]{20}$/);
  const hello = await db.command({ hello:1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly:true }).toArray()).length,0);
  owned = db;
  stage = 'source schemas';
  await initializeAdminIndexes();
  for (const model of [Access,ReviewEvent,ReviewInspection,DisputeStep,DisputeInspection,
    DisputeInvitation,DisputeEvidenceAccess]) {
    await model.createCollection();
    await model.createIndexes();
  }
  const table = name => db.collection(name);
  const grants = table('testAuditGrants');
  const receipts = table('testAuditAccess');
  const adminId = oid(), sessionId = oid(), token = newAdminToken();
  const email = 'integration@example.test', role = 'super_admin';
  // The auth verifier covers TOTP. Seed a short-lived synthetic login for the dashboard contract.
  await table('admins').insertOne({ _id:adminId,email,role,status:'active' });
  await table('adminSessions').insertOne({ _id:sessionId,adminId,tokenHash:hashAdminToken(token),
    revokedAt:null,expiresAt:new Date(Date.now()+1800000) });
  await grants.insertOne({ _id:adminId,role,permission:'audit:read',enabled:true });

  const actorId = oid(), loginId = oid(), reviewId = oid(), caseId = oid(), participantId = oid();
  const person = { actorId,loginId };
  const admin = { adminId:actorId,sessionId:loginId };
  const dispute = { ...person,caseId };
  const base = Date.now()-20*60000;
  const at = minutes => new Date(base+minutes*60000);
  const privateText = 'Private synthetic findings for verification only';
  const contentHash = hex(32);
  const target = oid();
  await AdminLog.create({ adminId,sessionId,action:'admin.login',createdAt:at(-5) });
  await AdminLog.create({ ...admin,action:'charger.evidence_view',targetId:target,targetType:'charger',
    evidenceType:'installation',verificationReference:privateText,createdAt:at(0) });
  await AdminLog.create({ ...admin,action:'user.suspend',targetId:participantId,targetType:'user',
    reason:privateText,createdAt:at(1) });
  await ReviewInspection.create({ ...person,reviewId,revision:0,createdAt:at(2) });
  await ReviewEvent.create({ ...person,reviewId,revision:1,actorType:'admin',action:'publish',
    previous:'pending',state:'published',reason:'meets_guidelines',createdAt:at(3) });
  await ReviewEvent.create({ reviewId,revision:2,actorId:participantId,loginId:oid(),actorType:'recipient',
    previous:'published',state:'reported',action:'report',reason:'privacy',createdAt:at(4) });
  const step = { ...dispute,assigneeId:actorId };
  await DisputeStep.create({ ...step,requestId:hex(16),revision:2,action:'claim',previous:'opened',
    status:'assigned',createdAt:at(4) });
  await DisputeStep.create({ ...step,requestId:hex(16),revision:3,action:'investigate',previous:'assigned',
    status:'investigating',createdAt:at(5) });
  const inspection = await DisputeInspection.create({ ...dispute,revision:3,createdAt:at(6) });
  const viewed = { ...dispute,inspectionId:inspection._id };
  await DisputeInvitation.create({ ...viewed,revision:3,participantId,createdAt:at(7) });
  await DisputeEvidenceAccess.create({ ...viewed,revision:3,contentHash,responseId:oid(),createdAt:at(8) });
  await DisputeStep.create({ ...step,requestId:hex(16),revision:4,action:'resolve',previous:'investigating',
    status:'resolved',inspectionId:inspection._id,outcome:'upheld',finding:privateText,createdAt:at(9) });
  // Analytics writes directly to this collection with asOf rather than a Mongoose timestamp.
  await table('testAnalyticsAccess').insertOne({ ...admin,role,action:'analytics.overview.read',asOf:at(9) });
  await table('testAnalyticsAccess').insertOne({ ...admin,role,action:'analytics.finance.read',asOf:at(-120) });

  stage = 'local HTTP transport';
  await assert.rejects(createControlledAuditApp(),{ status:503 });
  for (const name of flags) process.env[name] = 'true';
  const app = await createControlledAuditApp();
  server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:'+server.address().port;
  const key = hex(32);
  const hidden = [key,token,email,adminId,sessionId,actorId,loginId,reviewId,caseId,participantId,
    target,inspection._id,privateText,contentHash,'meets_guidelines','tokenHash','requestId','assigneeId'];
  const first = { area:'all',hours:1,cursors:[] };
  // Scope the browser adapter to this standalone process and the single loopback URL.
  globalThis.fetch = async (url,options) => {
    assert.equal(url,auditPath);
    assert.equal(options.method,'POST');
    assert.equal(options.cache,'no-store');
    assert.equal(options.redirect,'error');
    assert.equal(options.credentials,'omit');
    assert.equal(options.mode,'same-origin');
    assert.equal(options.headers.Authorization,'Bearer '+key);
    assert.equal(options.headers['X-WattHood-Audit'],'1');
    const response = await transport(origin+auditPath,{ ...options,signal:AbortSignal.timeout(45000),
      headers:{ ...options.headers,Origin:origin,Authorization:'Bearer '+token } });
    assert.match(response.headers.get('cache-control'),/no-store/);
    const body = await response.clone().text();
    for (const secret of hidden) assert.ok(!body.includes(String(secret)));
    return response;
  };
  const read = (state=first) => loadAudit(state,key);
  const reject = async (status,state=first) => {
    const before = await receipts.countDocuments();
    await assert.rejects(read(state),error => error.status===status && error.message==='Audit request failed');
    assert.equal(await receipts.countDocuments(),before);
  };
  const next = page => ({ ...first,cursors:[page.nextCursor],snapshot:page.snapshot });
  stage = 'initial snapshot';
  const before = await read();
  assert.equal(before.total,12);
  assert.equal(before.sensitiveReads,4);
  assert.equal(before.suspensions,1);
  assert.equal(before.rapidReadActors,0);
  assert.equal(before.items.length,pageSize);
  assert.ok(before.nextCursor);
  await ReviewInspection.create({ ...person,reviewId,revision:2,createdAt:at(10) });
  await reject(409,next(before));
  assert.match(safeMessage(409),/Refresh/);
  console.log('PASS: Eight audit sources, four sensitive reads and stale page rejection after a backfill');

  stage = 'monitoring boundary and concurrent pagination';
  async function sources() {
    const rows = {};
    for (const name of Object.keys(auditSources)) rows[name] = await table(name).find().sort({ _id:1 }).toArray();
    return rows;
  }
  const original = await sources();
  const current = await read();
  assert.equal(current.total,13);
  assert.equal(current.sensitiveReads,5);
  assert.equal(current.rapidReadActors,1);
  const [last,replay] = await Promise.all([read(next(current)),read(next(current))]);
  assert.deepEqual(last,replay);
  assert.equal(last.nextCursor,null);
  const all = [...current.items,...last.items];
  assert.equal(all.length,13);
  assert.equal(new Set(all.map(row => row.event)).size,13);
  assert.equal(new Set(all.map(row => row.area)).size,6);
  assert.equal(new Set(all.map(row => row.actor)).size,2);
  assert.equal(all.filter(row => row.rapidReadActor).length,12);
  assert.equal(all.filter(row => row.area==='access' && !row.rapidReadActor).length,1);
  const reviews = await read({ ...first,area:'reviews' });
  assert.equal(reviews.total,3);
  assert.equal(reviews.sensitiveReads,5);
  assert.equal(reviews.suspensions,1);
  assert.equal(new Set(reviews.items.map(row => row.target)).size,1);
  const cases = all.filter(row => row.area==='disputes');
  assert.equal(cases.length,6);
  assert.equal(new Set(cases.map(row => row.target)).size,1);
  assert.notEqual(cases[0].target,reviews.items[0].target);
  const daily = await read({ ...first,hours:24 });
  assert.equal(daily.total,14);
  assert.equal(daily.items[0].event,current.items[0].event);
  assert.equal(await receipts.countDocuments({ adminId,sessionId,action:'audit.timeline.read' }),6);
  assert.equal(await receipts.countDocuments({ continued:true }),2);
  console.log('PASS: Fifth read at ten minutes, role-private references, cross-area totals and concurrent page replay');

  stage = 'revocation and shutdown';
  await grants.updateOne({ _id:adminId },{ $set:{ enabled:false } });
  await reject(403,next(current));
  await grants.updateOne({ _id:adminId },{ $set:{ enabled:true } });
  assert.deepEqual(await read(next(current)),last);
  assert.equal(await receipts.countDocuments(),7);
  assert.deepEqual(await sources(),original);
  await logoutAdmin(adminId,sessionId);
  await reject(401);
  process.env.ADMIN_AUDIT_API_TEST_ENABLED = 'false';
  await reject(404);
  console.log('PASS: Grant removal and recovery, unchanged source events, exact receipts, logout and deactivation');
} catch (error) {
  const line = /verify-admin-audit-integration-db\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  const status = Number.isInteger(error?.status) ? ' status='+error.status : '';
  const code = Number.isInteger(error?.code) ? ' dbCode='+error.code : '';
  console.error('FAIL: Audit integration at '+stage+(line ? ' line '+line : '')+status+code);
  process.exitCode = 1;
} finally {
  globalThis.fetch = transport;
  if (server?.listening) {
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await closed;
  }
  try {
    if (owned) {
      assert.equal(owned,mongoose.connection.db);
      assert.equal(owned.databaseName,dbName);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary audit integration database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only '+dbName);
    process.exitCode = 1;
  } finally {
    flags.forEach((name,i) => {
      if (previous[i] === undefined) delete process.env[name];
      else process.env[name] = previous[i];
    });
    await mongoose.disconnect();
  }
}
