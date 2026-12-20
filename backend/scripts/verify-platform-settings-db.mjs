import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import Admin from '../src/models/admin.model.js';
import { hashPassword } from '../src/utils/password.js';
import { newTotpSecret, encryptTotpSecret, totpAtStep } from '../src/utils/adminSecurity.js';
import { initializeAdminIndexes, loginAdmin, getAdminSession, logoutAdmin } from '../src/services/adminAuth.service.js';
import { PlatformSettings, PlatformSettingChange, SettingsAccess } from '../src/models/platformSettings.model.js';
import { getTestPlatformSettings as read, changeTestPlatformSettings as write } from '../src/services/platformSettings.service.js';
import { settingDefaults } from '../src/utils/platformSettings.js';

const hex = size => randomBytes(size).toString('hex');
const name = 'wh_test_settings_'+hex(10);
const flags = ['PLATFORM_SETTINGS_TEST_ENABLED','ADMIN_TOTP_ENCRYPTION_KEY'];
const saved = flags.map(key => process.env[key]);
const deny = (status,promise) => assert.rejects(promise,{ status,message:'Platform settings unavailable' });
const command = (revision,changes) => ({ revision,changes,requestId:hex(16),reason:'operations' });
let owned,stage = 'dedicated test database';
try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI,/^mongodb(\+srv)?:\/\//);
  delete process.env.PLATFORM_SETTINGS_TEST_ENABLED;
  process.env.ADMIN_TOTP_ENCRYPTION_KEY = hex(32);
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,
    { dbName:name,autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName,name);
  assert.match(name,/^wh_test_settings_[a-f0-9]{20}$/);
  const hello = await db.command({ hello:1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly:true }).toArray()).length,0);
  owned = db;
  const table = key => db.collection(key);
  const versions = table('platformSettingChanges'), heads = table('platformSettings');
  const grants = table('testSettingsGrants'), access = table('testSettingsAccess');
  const head = () => heads.findOne({ _id:'operational' });
  const change = (collection,id,fields) => table(collection).updateOne({ _id:id },{ $set:fields });
  await initializeAdminIndexes();
  stage = 'synthetic login';
  async function login(label) {
    const _id = new mongoose.Types.ObjectId(), password = hex(20), secret = newTotpSecret();
    const email = label+'@example.test';
    await Admin.create({ _id,name:'Test manager',email,role:'super_admin',
      passwordHash:await hashPassword(password),totpSecretEncrypted:encryptTotpSecret(secret,_id) });
    const { token } = await loginAdmin({ email,password,otp:totpAtStep(secret,Math.floor(Date.now()/30000)) });
    const auth = await getAdminSession(token);
    assert.equal(auth.admin.id,String(_id));
    return { _id,auth,token,email };
  }
  const a = await login('first'), b = await login('second');
  const initial = command(0,{ discoveryRadiusKm:12 });
  stage = 'provisioning and required indexes';
  await deny(503,read(a.auth));
  process.env.PLATFORM_SETTINGS_TEST_ENABLED = 'true';
  await deny(503,read(a.auth));
  for (const model of [PlatformSettings,PlatformSettingChange,SettingsAccess]) {
    await model.createCollection();
    await model.createIndexes();
  }
  await db.createCollection('testSettingsGrants');
  await deny(401,read(null));
  await deny(401,read({ ...a.auth,sessionId:b.auth.sessionId }));
  await deny(403,read(a.auth));
  await grants.insertMany([a,b].map(({ _id }) => ({ _id,enabled:true,role:'super_admin',permission:'settings:manage' })));
  await deny(503,read(a.auth));
  await PlatformSettings.create({ _id:'operational',revision:0,values:{ ...settingDefaults } });
  await versions.dropIndex('settings_request');
  await deny(503,write(a.auth,initial));
  await PlatformSettingChange.createIndexes();
  await access.dropIndex('settings_reader_time');
  await deny(503,read(a.auth));
  await SettingsAccess.createIndexes();
  await change('testSettingsGrants',b._id,{ permission:'settings:read' });
  const view = await read(b.auth);
  assert.deepEqual(view,{ revision:0,values:settingDefaults,canManage:false,history:[] });
  await deny(403,write(b.auth,initial));
  await change('testSettingsGrants',b._id,{ permission:'settings:manage',enabled:[true] });
  await deny(403,read(b.auth));
  await change('testSettingsGrants',b._id,{ enabled:true });
  await change('admins',b._id,{ role:'analyst' });
  await deny(403,write(b.auth,initial));
  await change('admins',b._id,{ role:'super_admin',status:'suspended' });
  await deny(403,read(b.auth));
  await change('admins',b._id,{ status:'active' });
  assert.equal(await access.countDocuments(),1);
  assert.equal(await versions.countDocuments(),0);
  console.log('PASS: Test gate, real logins, required indexes, read-only grants, role and account checks');

  stage = 'rollback and invalid requests';
  await deny(400,write(a.auth,command(0,{ discoveryMaxRadiusKm:5 })));
  await deny(400,write(a.auth,command(0,{ bookingLeadMinutes:15 })));
  await deny(400,write(a.auth,command(0,{ platformFeePaise:1 })));
  const baseline = await head();
  await versions.createIndex({ sessionId:1 },{ unique:true,name:'force_rollback' });
  const [one,same] = await Promise.all([write(a.auth,initial),write(a.auth,initial)]);
  assert.deepEqual(one,same);
  assert.equal(one.revision,1);
  assert.equal(await versions.countDocuments(),1);
  const first = await head();
  assert.equal(first.revision,1);
  assert.equal(first.values.discoveryRadiusKm,12);
  const second = command(1,{ bookingLeadMinutes:20,bookingMaxMinutes:180 });
  const loginBefore = await table('adminSessions').findOne({ _id:a.auth.sessionId });
  await deny(503,write(a.auth,second));
  assert.deepEqual(await head(),first);
  assert.equal(await versions.countDocuments(),1);
  assert.deepEqual(await table('adminSessions').findOne({ _id:a.auth.sessionId }),loginBefore);
  await versions.dropIndex('force_rollback');
  assert.equal((await write(a.auth,second)).revision,2);
  assert.deepEqual(await write(a.auth,initial),one);
  await deny(409,write(a.auth,{ ...initial,reason:'safety' }));
  await deny(409,write(a.auth,{ ...initial,changes:{ discoveryRadiusKm:13 } }));
  await deny(409,write(b.auth,initial));
  assert.equal(await versions.countDocuments(),2);
  console.log('PASS: Concurrent duplicate submission, rollback after snapshot update, exact retry and conflict handling');

  stage = 'competing writers and private history';
  const attempts = await Promise.allSettled([
    write(a.auth,command(2,{ discoveryLimit:15 })),write(b.auth,command(2,{ bookingAdvanceDays:4 }))
  ]);
  assert.equal(attempts.filter(x => x.status === 'fulfilled' && x.value.revision === 3).length,1);
  assert.equal(attempts.filter(x => x.status === 'rejected' && x.reason.status === 409).length,1);
  const current = await read(a.auth);
  assert.equal(current.canManage,true);
  assert.deepEqual(current.history.map(r => r.revision),[3,2,1]);
  assert.deepEqual(current.history[2],one);
  const records = await versions.find().sort({ revision:1 }).toArray();
  assert.equal(records.length,3);
  assert.deepEqual(records[0].before,baseline.values);
  assert.deepEqual(records[2].after,current.values);
  for (const secret of [a._id,b._id,a.token,b.token,a.email,b.email,a.auth.sessionId,b.auth.sessionId,
    ...records.map(r => r.requestId)]) assert.ok(!JSON.stringify(current).includes(String(secret)));
  assert.equal(await access.countDocuments(),2);
  assert.equal(await access.countDocuments({ adminId:a._id,sessionId:a.auth.sessionId,revision:3 }),1);
  await assert.rejects(PlatformSettingChange.updateOne({ revision:1 },{ reason:'safety' }),/append-only/);
  await assert.rejects(SettingsAccess.deleteMany({}),/append-only/);
  const { _id,...copy } = records[0];
  await assert.rejects(versions.insertOne({ ...copy,requestId:hex(16) }),{ code:11000 });
  await assert.rejects(versions.insertOne({ ...copy,revision:4 }),{ code:11000 });
  console.log('PASS: One winner across admins, ordered history, private responses and unique revision and request indexes');

  stage = 'corruption and revocation';
  await change('platformSettingChanges',_id,{ after:baseline.values });
  await deny(503,read(a.auth));
  await deny(503,write(a.auth,initial));
  await change('platformSettingChanges',_id,{ after:copy.after });
  const stable = await head();
  await change('platformSettings','operational',{ revision:2 });
  await deny(503,read(a.auth));
  await change('platformSettings','operational',{ revision:3 });
  await change('testSettingsGrants',a._id,{ enabled:false });
  await deny(403,write(a.auth,initial));
  await change('testSettingsGrants',a._id,{ enabled:true });
  await logoutAdmin(a._id,a.auth.sessionId);
  await deny(401,write(a.auth,initial));
  await change('adminSessions',b.auth.sessionId,{ expiresAt:new Date(Date.now()-60000) });
  await deny(401,read(b.auth));
  delete process.env.PLATFORM_SETTINGS_TEST_ENABLED;
  await deny(503,read(b.auth));
  assert.equal(await access.countDocuments(),2);
  assert.deepEqual(await versions.find().sort({ revision:1 }).toArray(),records);
  assert.deepEqual(await head(),stable);
  console.log('PASS: Broken history and snapshot rejection, revoked grant, logout, expired session and deactivation');
} catch (error) {
  const line = /verify-platform-settings-db\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  const status = Number.isInteger(error?.status) ? ' status='+error.status : '';
  const code = Number.isInteger(error?.code) ? ' dbCode='+error.code : '';
  console.error('FAIL: Settings at '+stage+(line ? ' line '+line : '')+status+code);
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      assert.equal(owned,mongoose.connection.db);
      assert.equal(owned.databaseName,name);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary platform settings database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only '+name);
    process.exitCode = 1;
  } finally {
    flags.forEach((key,i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    });
    await mongoose.disconnect();
  }
}
