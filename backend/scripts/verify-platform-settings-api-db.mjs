import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import mongoose from 'mongoose';
import Admin from '../src/models/admin.model.js';
import { hashPassword } from '../src/utils/password.js';
import { newTotpSecret, encryptTotpSecret, totpAtStep, newAdminToken, hashAdminToken } from '../src/utils/adminSecurity.js';
import { initializeAdminIndexes, loginAdmin, getAdminSession, logoutAdmin } from '../src/services/adminAuth.service.js';
import { PlatformSettings, PlatformSettingChange, SettingsAccess } from '../src/models/platformSettings.model.js';
import { settingDefaults } from '../src/utils/platformSettings.js';
import { createControlledSettingsApp } from '../src/routes/platformSettings.routes.js';
import { settingsPath, editsPerMinute, bodyLimit } from '../src/utils/platformSettingsApi.js';

const hex = n => randomBytes(n).toString('hex');
const dbName = 'wh_test_settings_'+hex(10);
const flags = ['PLATFORM_SETTINGS_TEST_ENABLED','PLATFORM_SETTINGS_API_TEST_ENABLED','ADMIN_TOTP_ENCRYPTION_KEY'];
const previous = flags.map(k => process.env[k]);
const secrets = new Set(['requestId','sessionId','adminId','tokenHash','testSettingsGrants','whadm_']);
function command(revision,changes) {
  const requestId = hex(16);
  secrets.add(requestId);
  return { revision,requestId,reason:'operations',changes };
}
let owned,server,stage = 'replica set';
try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI,/^mongodb(\+srv)?:\/\//);
  process.env.ADMIN_TOTP_ENCRYPTION_KEY = hex(32);
  delete process.env.PLATFORM_SETTINGS_API_TEST_ENABLED;
  process.env.PLATFORM_SETTINGS_TEST_ENABLED = 'true';
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{ dbName,autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName,dbName);
  assert.match(dbName,/^wh_test_settings_[0-9a-f]{20}$/);
  const hello = await db.command({ hello:1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly:true }).toArray()).length,0);
  owned = db;
  const table = name => db.collection(name);
  const grants = table('testSettingsGrants'), sessions = table('adminSessions');
  const reads = table('testSettingsAccess'), changes = table('platformSettingChanges');
  const head = () => table('platformSettings').findOne({ _id:'operational' });
  const change = (collection,_id,fields) => collection.updateOne({ _id },{ $set:fields });
  stage = 'activation and session index';
  await assert.rejects(createControlledSettingsApp(),{ status:503 });
  process.env.PLATFORM_SETTINGS_API_TEST_ENABLED = 'true';
  await db.createCollection('adminSessions');
  await assert.rejects(createControlledSettingsApp(),{ status:503 });
  await initializeAdminIndexes();
  process.env.PLATFORM_SETTINGS_TEST_ENABLED = 'false';
  await assert.rejects(createControlledSettingsApp(),{ status:503 });
  process.env.PLATFORM_SETTINGS_TEST_ENABLED = 'true';
  await db.createCollection('testSettingsGrants');
  for (const model of [PlatformSettings,PlatformSettingChange,SettingsAccess]) {
    await model.createCollection();
    await model.createIndexes();
  }
  await PlatformSettings.create({ _id:'operational',revision:0,values:{ ...settingDefaults } });
  stage = 'synthetic admin logins';
  async function login(label,permission) {
    const id = new mongoose.Types.ObjectId(),secret = newTotpSecret(),password = hex(20);
    const email = label+'@example.test';
    await Admin.create({ _id:id,name:'Synthetic manager',email,role:'super_admin',
      passwordHash:await hashPassword(password),totpSecretEncrypted:encryptTotpSecret(secret,id) });
    const { token } = await loginAdmin({ email,password,otp:totpAtStep(secret,Math.floor(Date.now()/30000)) });
    const auth = await getAdminSession(token);
    assert.equal(auth.admin.id,String(id));
    for (const value of [id,email,token,auth.sessionId]) secrets.add(String(value));
    if (permission) await grants.insertOne({ _id:id,role:'super_admin',permission,enabled:true });
    return { id,token,sessionId:auth.sessionId };
  }
  const a = await login('manager','settings:manage'), b = await login('peer','settings:manage');
  const reader = await login('reader','settings:read'), limited = await login('limited',null);
  const api = await createControlledSettingsApp();
  server = api.listen(0,'127.0.0.1');
  await once(server,'listening');
  const port = server.address().port,origin = 'http://127.0.0.1:'+port;

  async function call(expected,who=a,body,options={}) {
    const raw = options.raw ?? (body === undefined ? '' : JSON.stringify(body));
    const method = options.method ?? (body === undefined && options.raw === undefined ? 'GET' : 'PATCH');
    const headers = { 'X-WattHood-Settings':'1',
      ...(method === 'PATCH' ? { Origin:origin,'Content-Type':'application/json' } : {}),
      ...(raw ? { 'Content-Length':Buffer.byteLength(raw) } : {}),
      ...(who ? { Authorization:'Bearer '+who.token } : {}),...options.headers };
    const response = await new Promise((resolve,reject) => {
      const req = request({ hostname:'127.0.0.1',port,agent:false,method,path:options.path ?? settingsPath,headers },res => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data',chunk => { text += chunk; });
        res.on('error',reject);
        res.on('end',() => resolve({ status:res.statusCode,text,headers:res.headers }));
      });
      req.setTimeout(45000,() => req.destroy(new Error('Test timeout')));
      req.on('error',reject);
      req.end(raw);
    });
    const { status,text } = response;
    if (Array.isArray(expected)) assert.ok(expected.includes(status));
    else assert.equal(status,expected);
    assert.equal(response.headers['cache-control'],'private, no-store');
    assert.equal(response.headers['cross-origin-resource-policy'],'same-origin');
    for (const key of ['etag','set-cookie','access-control-allow-origin','x-powered-by']) assert.equal(response.headers[key],undefined);
    if (status === 429) assert.ok(Number(response.headers['retry-after']) > 0);
    for (const value of secrets) assert.ok(!text.includes(value));
    const json = JSON.parse(text);
    assert.equal(json.success,status === 200);
    assert.deepEqual(Object.keys(json).sort(),status === 200 ? ['data','success'] : ['message','success']);
    return json.data;
  }

  stage = 'HTTP boundaries';
  const first = command(0,{ discoveryRadiusKm:12 });
  await call(404,a,undefined,{ method:'POST' });
  await call(404,a,undefined,{ path:settingsPath+'?revision=1' });
  await call(403,a,undefined,{ headers:{ 'X-WattHood-Settings':'0' } });
  await call(403,a,first,{ headers:{ Origin:'https://example.invalid' } });
  await call(403,a,undefined,{ headers:{ Forwarded:'local' } });
  await call(415,a,first,{ headers:{ 'Content-Type':'text/plain' } });
  await call(413,a,undefined,{ raw:'x'.repeat(bodyLimit+1) });
  await call(401,null);
  await call(401,{ token:'ordinary.user.token' },first);
  await call(403,limited);
  await call(403,reader,first);
  await call(400,b,first,{ raw:JSON.stringify(first).replace('"discoveryRadiusKm":12','"discoveryRadiusKm":5,"discoveryRadiusKm":12') });
  await call(400,b,{ ...first,adminId:String(a.id) });
  await call(400,b,command(0,{ feeBps:10 }));
  await call(400,b,command(0,{ discoveryMaxRadiusKm:5 }));
  await call(400,b,command(0,{ discoveryRadiusKm:10 }));
  assert.equal(await reads.countDocuments(),0);
  assert.equal(await changes.countDocuments(),0);
  const baseline = await call(200,reader);
  assert.deepEqual(baseline,{ revision:0,values:settingDefaults,history:[],canManage:false });
  console.log('PASS: Activation, request boundaries, authentication, read-only grants and protected fields');

  stage = 'idempotency and grant downgrade';
  const [one,retry] = await Promise.all([call(200,a,first),call(200,a,first)]);
  assert.deepEqual(one,retry);
  assert.equal(one.revision,1);
  assert.deepEqual(one.changes,first.changes);
  assert.equal(await changes.countDocuments(),1);
  await call(409,a,{ ...first,reason:'safety' });
  await call(409,b,first);
  await change(grants,a.id,{ permission:'settings:read' });
  await call(403,a,first);
  assert.equal((await call(200,a)).canManage,false);
  await change(grants,a.id,{ permission:'settings:manage' });
  assert.deepEqual(await call(200,a,first),one);
  console.log('PASS: One audited change on concurrent retry, conflict handling and denied replay after downgrade');

  stage = 'competing edits and rollback';
  const edits = [command(1,{ bookingAdvanceDays:4 }),command(1,{ bookingLeadMinutes:20 })];
  const results = await Promise.all([call([200,409],a,edits[0]),call([200,409],b,edits[1])]);
  assert.equal(results.filter(Boolean).length,1);
  const winner = results.find(Boolean);
  assert.equal(winner.revision,2);
  const stable = await head();
  assert.deepEqual(stable.values,{ ...settingDefaults,...one.changes,...winner.changes });
  assert.equal(await changes.countDocuments(),2);
  // Both version two and the next edit start with the same discovery limit.
  await changes.createIndex({ 'before.discoveryLimit':1 },{ unique:true,name:'fixture_conflict',
    partialFilterExpression:{ revision:{ $gte:2 } } });
  const third = command(2,{ discoveryLimit:15,bookingMaxMinutes:240 });
  await call(503,a,third);
  assert.deepEqual(await head(),stable);
  assert.equal(await changes.countDocuments(),2);
  await changes.dropIndex('fixture_conflict');
  const saved = await call(200,a,third);
  assert.equal(saved.revision,3);
  assert.deepEqual(await call(200,a,first),one);
  const view = await call(200,reader);
  assert.equal(view.canManage,false);
  assert.deepEqual(view.values,{ ...stable.values,...third.changes });
  assert.deepEqual(view.history,[saved,winner,one]);
  assert.equal(await reads.countDocuments({ adminId:reader.id,sessionId:reader.sessionId }),2);
  assert.equal(await reads.countDocuments(),3);
  console.log('PASS: Competing managers, post-update rollback, recovery, private history and exact read receipts');

  stage = 'missing indexes and revocation';
  const final = await head();
  await sessions.dropIndex('tokenHash_1');
  await call(503,a);
  await sessions.createIndex({ tokenHash:1 },{ unique:true });
  await changes.dropIndex('settings_revision');
  await call(503,a,third);
  await PlatformSettingChange.createIndexes();
  await change(grants,a.id,{ enabled:false });
  await call(403,a);
  await call(403,a,third);
  await change(table('admins'),b.id,{ role:'analyst' });
  await call(403,b);
  await change(table('admins'),b.id,{ role:'super_admin',status:'suspended' });
  await call(401,b);
  await change(sessions,b.sessionId,{ expiresAt:new Date(Date.now()-60000) });
  await change(table('admins'),b.id,{ status:'active' });
  await call(401,b);
  await logoutAdmin(a.id,a.sessionId);
  await call(401,a);
  assert.equal(await reads.countDocuments(),3);
  console.log('PASS: Missing indexes, grant removal, changed roles, suspension, expiration and logout');

  stage = 'separate edit limits and deactivation';
  await grants.insertOne({ _id:limited.id,role:'super_admin',enabled:true,permission:'settings:manage' });
  const secondToken = newAdminToken();
  await sessions.insertOne({ adminId:limited.id,tokenHash:hashAdminToken(secondToken),
    expiresAt:new Date(Date.now()+1800000),revokedAt:null });
  const fourth = command(3,{ bookingMaxMinutes:120 });
  for (let i=0;i<editsPerMinute;i++) await call(400,limited,undefined,{ raw:'{}' });
  await call(429,{ token:secondToken },fourth);
  assert.equal((await call(200,limited)).canManage,true);
  await call(403,reader,fourth);
  process.env.PLATFORM_SETTINGS_API_TEST_ENABLED = 'false';
  await call(404,reader);
  process.env.PLATFORM_SETTINGS_API_TEST_ENABLED = 'true';
  process.env.PLATFORM_SETTINGS_TEST_ENABLED = 'false';
  await call(404,reader);
  assert.equal(await reads.countDocuments(),4);
  assert.equal(await changes.countDocuments(),3);
  assert.deepEqual(await head(),final);
  console.log('PASS: Account-wide write throttling, independent reads, runtime shutdown and unchanged final snapshot');
} catch (error) {
  const line = /verify-platform-settings-api-db\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  const code = Number.isInteger(error?.code) ? ' dbCode='+error.code : '';
  const mismatch = Number.isInteger(error?.expected) && Number.isInteger(error?.actual)
    ? ' expected='+error.expected+' actual='+error.actual : '';
  console.error('FAIL: Settings HTTP at '+stage+(line ? ' line '+line : '')+code+mismatch);
  process.exitCode = 1;
} finally {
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
      console.log('PASS: Temporary settings HTTP database removed');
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
