import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import { createInterface } from 'node:readline';
import { basename,resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { path,snapshot,receipt,prepare,formValues } from '../../admin/src/settings/settingsDashboard.js';
import mongoose from 'mongoose';
import Admin from '../src/models/admin.model.js';
import { hashPassword } from '../src/utils/password.js';
import { newTotpSecret, encryptTotpSecret, totpAtStep } from '../src/utils/adminSecurity.js';
import { initializeAdminIndexes, loginAdmin, getAdminSession, logoutAdmin } from '../src/services/adminAuth.service.js';
import { PlatformSettings, PlatformSettingChange, SettingsAccess } from '../src/models/platformSettings.model.js';
import { settingDefaults } from '../src/utils/platformSettings.js';
import { createControlledSettingsApp } from '../src/routes/platformSettings.routes.js';
import { settingsPath, requestStatus } from '../src/utils/platformSettingsApi.js';

const hex = n => randomBytes(n).toString('hex');
const dbName = 'wh_test_settings_'+hex(10);
const flags = ['PLATFORM_SETTINGS_TEST_ENABLED','PLATFORM_SETTINGS_API_TEST_ENABLED','ADMIN_TOTP_ENCRYPTION_KEY'];
const previous = flags.map(k => process.env[k]);
const secrets = new Set(['requestId','sessionId','adminId','tokenHash','testSettingsGrants','whadm_']);
let owned,server,stage = 'replica set';
try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.equal(path,settingsPath);
  const directory = resolve(process.argv[2] ?? '.');
  assert.match(basename(directory),/^WattHood-SettingsUI-[a-f0-9-]{36}$/i);
  const html = await readFile(resolve(directory,'index.html'),'utf8');
  assert.match(html,/id="root"/);
  const files = [...html.matchAll(/(?:src|href)="(\/assets\/[\w-]+\.(?:css|js))"/g)].map(m => m[1]);
  assert.ok(files.length >= 2);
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
  const keys = new Map();
  for (const user of [manager,reader]) {
    user.key = hex(32);
    secrets.add(user.key);
    keys.set('Bearer '+user.key,user.token);
  }
  stage = 'isolated listener';
  const api = await createControlledSettingsApp();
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
    const token = keys.get(req.headers.authorization);
    if (!token) return res.sendStatus(401);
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
    for (const user of [manager,reader]) assert.ok(!content.includes(user.key) && !content.includes(user.token));
  }

  async function call(user,sent,expected=200,extra={}) {
    const headers = { Authorization:'Bearer '+user.key, Origin:origin,'X-WattHood-Settings':'1',
      ...(sent ? { 'Content-Type':'application/json' } : {}),...extra };
    const response = await fetch(origin+path,{ method:sent ? 'PATCH' : 'GET', headers,
      body:sent ? JSON.stringify(sent) : undefined,redirect:'error',signal:AbortSignal.timeout(45000) });
    assert.equal(response.status,expected);
    assert.match(response.headers.get('cache-control'),/no-store/);
    const text = await response.text();
    for (const value of secrets) assert.ok(!text.includes(value));
    if (expected === 200) return sent ? receipt(JSON.parse(text),sent) : snapshot(JSON.parse(text));
  }
  await call(reader,null,401,{ Authorization:'Bearer '+manager.token });
  await call(manager,null,403,{ Origin:'https://example.invalid' });
  assert.equal(await reads.countDocuments(),0);
  console.log('PASS: Isolated settings assets, preview keys and origin checks');
  stage = 'role views and edits';
  let current = await call(manager);
  assert.equal(current.canManage,true);
  assert.equal(current.revision,0);
  const edit = (reason,patch) => {
    const sent = prepare(current,formValues({ ...current.values,...patch }),reason);
    secrets.add(sent.requestId);
    return sent;
  };
  const first = edit('operations',{ discoveryRadiusKm:12,discoveryLimit:24 });
  const stale = edit('operations',{ discoveryRadiusKm:15 });
  await call(reader,first,403);
  assert.equal(await changes.countDocuments(),0);
  const original = await call(manager,first);
  await call(manager,stale,409);
  current = await call(manager);
  const second = await call(manager,edit('safety',{ bookingLeadMinutes:30 }));
  current = await call(manager);
  const third = await call(manager,edit('correction',{ bookingMaxMinutes:360 }));
  assert.deepEqual(await call(manager,first),original);
  const view = await call(reader);
  assert.equal(view.canManage,false);
  assert.deepEqual(view.history,[third,second,original]);
  assert.deepEqual(view.values,{ ...settingDefaults,discoveryRadiusKm:12,discoveryLimit:24,
    bookingLeadMinutes:30,bookingMaxMinutes:360 });
  assert.deepEqual(await call(manager),{ ...view,canManage:true });
  assert.equal(await reads.countDocuments(),5);
  assert.equal(await changes.countDocuments(),3);
  console.log('PASS: Manager updates, read-only denial, stale edit, replay and shared revision history');
  if (process.argv[3] === '--browser') {
    stage = 'interactive preview';
    console.log('Private links for this run only. Do not share them.');
    console.log('Manager link: '+origin+'/#'+manager.key);
    console.log('Read-only link: '+origin+'/#'+reader.key);
    console.log('Try an edit, refresh the read-only tab and check history. Press Enter when finished. Closes in 20 minutes.');
    const input = createInterface({ input:process.stdin,output:process.stdout });
    const timer = setTimeout(() => input.close(),1200000);
    input.once('line',() => input.close());
    await once(input,'close');
    clearTimeout(timer);
  }
  stage = 'final history and session cleanup';
  stopping = true;
  keys.clear();
  await new Promise(resolve => server.close(resolve));
  const last = await head();
  assert.equal(last.revision,await changes.countDocuments());
  assert.equal(await changes.countDocuments({ adminId:reader.id }),0);
  assert.equal(await changes.countDocuments({ adminId:manager.id }),last.revision);
  for (const user of [manager,reader]) {
    await logoutAdmin(user.id,user.sessionId);
    assert.equal(await getAdminSession(user.token),null);
  }
  console.log('PASS: Revision count verified and both synthetic sessions revoked');
} catch (error) {
  const line = /preview-platform-settings\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  const code = Number.isInteger(error?.code) ? ' dbCode='+error.code : '';
  const mismatch = Number.isInteger(error?.expected) && Number.isInteger(error?.actual)
    ? ' expected='+error.expected+' actual='+error.actual : '';
  console.error('FAIL: Settings preview at '+stage+(line ? ' line '+line : '')+code+mismatch);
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
      console.log('PASS: Temporary settings preview database removed');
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
