import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { path,exchange,formValues,inspectDraft,prepare,reapply,mayEdit,fields }
  from '../../admin/src/settings/settingsDashboard.js';
import { parseDiscoveryQuery } from '../src/utils/discovery.js';
import { validRequestWindow } from '../src/utils/booking.js';
import { calculateTestBill } from '../src/utils/paymentBilling.js';
import mongoose from 'mongoose';
import Admin from '../src/models/admin.model.js';
import { hashPassword } from '../src/utils/password.js';
import { newTotpSecret, encryptTotpSecret, totpAtStep } from '../src/utils/adminSecurity.js';
import { initializeAdminIndexes, loginAdmin, getAdminSession, logoutAdmin } from '../src/services/adminAuth.service.js';
import { PlatformSettings, PlatformSettingChange, SettingsAccess } from '../src/models/platformSettings.model.js';
import { settingDefaults } from '../src/utils/platformSettings.js';
import { createControlledSettingsApp } from '../src/routes/platformSettings.routes.js';
import { settingsPath } from '../src/utils/platformSettingsApi.js';

const hex = n => randomBytes(n).toString('hex');
const dbName = 'wh_test_settings_'+hex(10);
const flags = ['PLATFORM_SETTINGS_TEST_ENABLED','PLATFORM_SETTINGS_API_TEST_ENABLED','ADMIN_TOTP_ENCRYPTION_KEY'];
const previous = flags.map(k => process.env[k]);
const secrets = new Set(['requestId','sessionId','adminId','tokenHash','testSettingsGrants','whadm_']);
const transport = globalThis.fetch;
function checkConsumers() {
  const position = { lat:'21.14',lng:'79.08' };
  const search = parseDiscoveryQuery(position);
  assert.equal(search.radiusKm,10);
  assert.equal(search.limit,20);
  assert.equal(parseDiscoveryQuery({ ...position,radiusKm:'50' }).radiusKm,50);
  assert.throws(() => parseDiscoveryQuery({ ...position,radiusKm:'51' }));
  const minute = 60000, start = Date.UTC(2030,0,10,12);
  const allowed = (lead,duration) => validRequestWindow(new Date(start),new Date(start+duration*minute),
    new Date(start-lead*minute));
  assert.equal(allowed(15,480),true);
  assert.equal(allowed(14,480),false);
  assert.equal(allowed(15,510),false);
  assert.equal(allowed(7*1440-30,30),true);
  assert.equal(allowed(7*1440-29,30),false);
  assert.deepEqual(calculateTestBill(10000,500,1800),{
    electricityCostPaise:10000,platformFeePaise:500,feeTaxPaise:90,totalPaise:10590
  });
}
let owned,server,stage = 'replica set';
try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.equal(path,settingsPath);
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
  const grants = table('testSettingsGrants');
  const reads = table('testSettingsAccess'), changes = table('platformSettingChanges');
  const head = () => table('platformSettings').findOne({ _id:'operational' });
  stage = 'settings indexes';
  process.env.PLATFORM_SETTINGS_API_TEST_ENABLED = 'true';
  await initializeAdminIndexes();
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
  const manager = await login('manager','settings:manage');
  const reader = await login('reader','settings:read');
  const peer = await login('peer','settings:manage');
  const users = [manager,peer,reader];
  const credentials = new Map();
  for (const user of users) {
    user.key = hex(32);
    credentials.set('Bearer '+user.key,user.token);
    secrets.add(user.key);
  }

  let origin;
  async function listen() {
    const app = await createControlledSettingsApp();
    server = app.listen(0,'127.0.0.1');
    await once(server,'listening');
    origin = 'http://127.0.0.1:'+server.address().port;
  }
  await listen();
  const readsExpected = [];
  const writes = [];
  let loseResponse = false;
  // Adapt the dashboard's relative fetch to a loopback listener and a synthetic login.
  // Keep the dashboard validators, serialization, middleware and database transactions intact.
  globalThis.fetch = async (url,options) => {
    assert.equal(url,settingsPath);
    assert.equal(options.mode,'same-origin');
    assert.equal(options.credentials,'omit');
    assert.equal(options.cache,'no-store');
    assert.equal(options.redirect,'error');
    const token = credentials.get(options.headers.Authorization);
    assert.ok(token);
    const headers = { ...options.headers,Authorization:'Bearer '+token,Origin:origin };
    const response = await transport(origin+url,{ ...options,headers });
    assert.match(response.headers.get('cache-control'),/no-store/);
    assert.equal(response.headers.get('set-cookie'),null);
    const text = await response.clone().text();
    for (const value of secrets) assert.ok(!text.includes(value));
    if (loseResponse && options.method === 'PATCH') {
      assert.equal(response.status,200);
      loseResponse = false;
      await response.body.cancel();
      throw new Error('Simulated lost response');
    }
    return response;
  };
  const call = (who,sent) => exchange(who.key,AbortSignal.timeout(45000),sent);
  async function read(who,revision) {
    const view = await call(who);
    assert.equal(view.revision,revision);
    readsExpected.push({ adminId:who.id,sessionId:who.sessionId,revision });
    return view;
  }
  function edit(state,patch,reason='operations') {
    const sent = prepare(state,formValues({ ...state.values,...patch }),reason);
    secrets.add(sent.requestId);
    return sent;
  }
  function record(who,sent,result) {
    assert.equal(result.revision,writes.length+1);
    writes.push({ who,sent,result });
  }
  async function save(who,sent) {
    const result = await call(who,sent);
    record(who,sent,result);
    return result;
  }

  stage = 'initial contract and access';
  checkConsumers();
  const baseline = await read(manager,0);
  assert.deepEqual(baseline.values,settingDefaults);
  assert.equal(mayEdit(baseline),true);
  const readonly = await read(reader,0);
  assert.equal(mayEdit(readonly),false);
  const first = edit(baseline,{ discoveryMaxRadiusKm:18,bookingAdvanceDays:5,bookingLeadMinutes:30 },'safety');
  await assert.rejects(call(reader,first),{ status:403 });
  await assert.rejects(call(manager,{ ...first,changes:{ feeBps:500 } }),{ status:400 });
  assert.equal(await changes.countDocuments(),0);
  console.log('PASS: Dashboard defaults, read-only access and fee field rejection');

  stage = 'stale draft recovery';
  const other = await read(peer,0);
  const stale = edit(other,{ discoveryRadiusKm:22,bookingMaxMinutes:300 });
  const original = await save(manager,first);
  await assert.rejects(call(peer,stale),{ status:409 });
  const latest = await read(peer,1);
  const draft = reapply(latest,stale);
  assert.equal(draft.bookingLeadMinutes,'30');
  assert.ok(inspectDraft(latest.values,draft).errors.discoveryRadiusKm);
  assert.throws(() => prepare(latest,draft,'correction'));
  draft.discoveryRadiusKm = '14';
  const corrected = prepare(latest,draft,'correction');
  assert.notEqual(corrected.requestId,stale.requestId);
  secrets.add(corrected.requestId);
  assert.deepEqual(corrected.changes,{ discoveryRadiusKm:14,bookingMaxMinutes:300 });
  await save(peer,corrected);
  console.log('PASS: Conflicting draft revalidated under the new radius limit without overwriting unrelated edits');

  stage = 'lost response and listener restart';
  const prior = await read(manager,2);
  const lost = edit(prior,{ discoveryLimit:32 });
  loseResponse = true;
  await assert.rejects(call(manager,lost),/Simulated lost response/);
  assert.equal((await head()).revision,3);
  await new Promise(resolve => server.close(resolve));
  await listen();
  const [one,two] = await Promise.all([call(manager,lost),call(manager,lost)]);
  assert.deepEqual(one,two);
  record(manager,lost,one);
  assert.equal(await changes.countDocuments(),3);
  checkConsumers();
  console.log('PASS: Lost save response, listener restart and concurrent identical retries produced one revision');

  stage = 'history window and grant downgrade';
  let view = await read(peer,3);
  for (let revision=4;revision<=12;revision++) {
    await save(peer,edit(view,{ discoveryLimit:revision+10 }));
    view = await read(peer,revision);
  }
  assert.equal(view.history.length,10);
  assert.deepEqual(view.history,writes.slice(-10).reverse().map(row => row.result));
  assert.deepEqual(await call(manager,first),original);
  assert.equal((await head()).revision,12);
  const downgrade = await grants.updateOne({ _id:manager.id },{ $set:{ permission:'settings:read' } });
  assert.equal(downgrade.modifiedCount,1);
  await assert.rejects(call(manager,first),{ status:403 });
  for (const user of [manager,reader]) {
    assert.deepEqual(await read(user,12),{ ...view,canManage:false });
  }
  console.log('PASS: Twelve revisions, private ten-entry history, old receipt replay and immediate grant downgrade');

  stage = 'receipt consistency and deactivation';
  const records = await changes.find().sort({ revision:1 }).toArray();
  assert.equal(records.length,writes.length);
  let before = { ...settingDefaults };
  for (const [index,entry] of records.entries()) {
    const { who,sent,result } = writes[index];
    assert.ok(entry.adminId.equals(who.id) && entry.sessionId.equals(who.sessionId));
    assert.equal(entry.revision,index+1);
    assert.equal(entry.requestId,sent.requestId);
    assert.equal(entry.reason,sent.reason);
    assert.equal(entry.createdAt.toISOString(),result.changedAt);
    assert.deepEqual(entry.before,before);
    before = { ...before,...sent.changes };
    assert.deepEqual(entry.after,before);
  }
  assert.deepEqual(view.values,before);
  assert.ok(fields.every(f => view.values[f.key] !== f.initial));
  const final = await head();
  assert.deepEqual(final.values,before);
  await logoutAdmin(peer.id,peer.sessionId);
  await assert.rejects(call(peer),{ status:401 });
  delete process.env.PLATFORM_SETTINGS_API_TEST_ENABLED;
  await assert.rejects(call(reader),{ status:404 });
  assert.deepEqual(await head(),final);
  const actualReads = await reads.find({},{ projection:{ adminId:1,sessionId:1,revision:1,_id:0 } }).toArray();
  const signature = row => [String(row.adminId),String(row.sessionId),row.revision].join('/');
  assert.deepEqual(actualReads.map(signature).sort(),readsExpected.map(signature).sort());
  assert.deepEqual(await changes.find().sort({ revision:1 }).toArray(),records);
  for (const user of [manager,reader]) await logoutAdmin(user.id,user.sessionId);
  for (const user of users) assert.equal(await getAdminSession(user.token),null);
  checkConsumers();
  console.log('PASS: All read receipts and change records matched, logout and deactivation blocked access');
  console.log('PASS: Discovery and booking boundaries and simulated fee calculation stayed unchanged');
} catch (error) {
  const line = /verify-platform-settings-integration-db\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  const code = Number.isInteger(error?.code) ? ' dbCode='+error.code : '';
  const mismatch = Number.isInteger(error?.expected) && Number.isInteger(error?.actual)
    ? ' expected='+error.expected+' actual='+error.actual : '';
  console.error('FAIL: Settings integration at '+stage+(line ? ' line '+line : '')+code+mismatch);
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
      console.log('PASS: Temporary settings integration database removed');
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
