import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { parseDiscoveryQuery } from '../src/utils/discovery.js';
import { MAX_ADVANCE_MS, validInterval, validRequestWindow } from '../src/utils/booking.js';
import {
  settingsEnabled,settingDefaults,settingsValues,parseSettingsChange,
  applySettingsChange,changedValues,versionLimit
} from '../src/utils/platformSettings.js';
import { PlatformSettings,PlatformSettingChange,SettingsAccess } from '../src/models/platformSettings.model.js';
import { getTestPlatformSettings } from '../src/services/platformSettings.service.js';

const state = { revision:0,values:settingDefaults };
const command = { revision:0,requestId:'a'.repeat(32),reason:'operations',changes:{ discoveryRadiusKm:20 } };
const parse = changes => parseSettingsChange({ ...command,changes });
const invalid = fn => assert.throws(fn,{ status:400 });
const oid = () => new mongoose.Types.ObjectId();

test('Isolate the exact test flag, environment and database name', () => {
  const env = { NODE_ENV:'test',PLATFORM_SETTINGS_TEST_ENABLED:'true' };
  const db = 'wh_test_settings_'+'a'.repeat(20);
  assert.equal(settingsEnabled(env,db),true);
  for (const name of ['watthood_dev',db+'a',db.toUpperCase(),'wh_test_audit_'+'a'.repeat(20)]) {
    assert.equal(settingsEnabled(env,name),false);
  }
  assert.equal(settingsEnabled({ ...env,NODE_ENV:'production' },db),false);
  assert.equal(settingsEnabled({ ...env,PLATFORM_SETTINGS_TEST_ENABLED:true },db),false);
});
test('Disconnected storage never returns unaudited defaults', async () => {
  await assert.rejects(getTestPlatformSettings(null),{ status:503 });
});
test('Baseline matches discovery defaults and existing booking limits', () => {
  const { radiusKm,limit } = parseDiscoveryQuery({ lat:'0',lng:'0' });
  assert.equal(settingDefaults.discoveryRadiusKm,radiusKm);
  assert.equal(settingDefaults.discoveryLimit,limit);
  assert.equal(settingDefaults.bookingAdvanceDays*86400000,MAX_ADVANCE_MS);
  const start = new Date('2026-12-10T08:00:00Z');
  const end = new Date(+start+settingDefaults.bookingMaxMinutes*60000);
  assert.ok(validInterval(start,end));
  assert.ok(!validInterval(start,new Date(+end+30*60000)));
  const now = new Date(+start-settingDefaults.bookingLeadMinutes*60000);
  assert.ok(validRequestWindow(start,end,now));
  assert.ok(!validRequestWindow(start,end,new Date(+now+1)));
});
test('All minimum and maximum field boundaries are accepted', () => {
  assert.doesNotThrow(() => settingsValues({ discoveryRadiusKm:1,discoveryMaxRadiusKm:1,discoveryLimit:1,
    bookingLeadMinutes:15,bookingAdvanceDays:1,bookingMaxMinutes:30 }));
  assert.doesNotThrow(() => settingsValues({ discoveryRadiusKm:50,discoveryMaxRadiusKm:50,discoveryLimit:50,
    bookingLeadMinutes:120,bookingAdvanceDays:7,bookingMaxMinutes:480 }));
});
test('Reject out-of-range fields and off-grid booking times', () => {
  for (const [field,values] of Object.entries({ discoveryRadiusKm:[0,51],discoveryMaxRadiusKm:[0,51],
    discoveryLimit:[-1,51],bookingLeadMinutes:[10,17,125],bookingAdvanceDays:[0,8],bookingMaxMinutes:[0,45,510] })) {
    for (const value of values) invalid(() => parse({ [field]:value }));
  }
});
test('Numbers never coerce from strings, arrays, null or booleans', () => {
  for (const discoveryLimit of ['10',[10],null,true,false,1.5,NaN,Infinity,{},undefined]) {
    invalid(() => parse({ discoveryLimit }));
  }
});
test('Reject empty, incomplete or operator-bearing records', () => {
  for (const value of [null,[],{},new Date(),{ $set:settingDefaults },{ 'settings.limit':5 },
    JSON.parse('{"__proto__":3}'),Object.create({ discoveryLimit:10 })]) invalid(() => parse(value));
  invalid(() => settingsValues({ discoveryLimit:3 }));
});
test('Reject inherited, hidden, accessor and symbol fields', () => {
  const data = { discoveryLimit:3 };
  invalid(() => parse({ ...data,[Symbol('setting')]:2 }));
  invalid(() => parse(Object.defineProperty({ ...data },'extra',{ value:1 })));
  invalid(() => parse({ get discoveryLimit() { throw new Error('Must not run'); } }));
});
test('Reject access controls, fees, secrets and production switches', () => {
  for (const field of ['role','adminId','platformFeePaise','feeBps','token','enabled','livePayments','bookingSlotMinutes']) {
    invalid(() => parse({ ...command.changes,[field]:1 }));
  }
});
test('Require exact fields, a bounded revision and canonical request ID', () => {
  for (const bad of [{ extra:1 },{ revision:-1 },{ revision:versionLimit },{ revision:0.5 },{ revision:'0' },
    { requestId:'A'.repeat(32) },{ requestId:'a'.repeat(31) },{ requestId:[] },{ reason:'private free text' }]) {
    invalid(() => parseSettingsChange({ ...command,...bad }));
  }
  invalid(() => parseSettingsChange({ ...command.changes }));
});
test('A radius cap cannot exclude the unchanged default', () => {
  invalid(() => applySettingsChange(state,parse({ discoveryMaxRadiusKm:5 })));
  invalid(() => parse({ discoveryMaxRadiusKm:5,discoveryRadiusKm:6 }));
  const result = applySettingsChange(state,parse({ discoveryMaxRadiusKm:5,discoveryRadiusKm:4 }));
  assert.equal(result.values.discoveryMaxRadiusKm,5);
  assert.equal(result.values.discoveryRadiusKm,4);
});
test('Require changed fields only and reject stale writes', () => {
  invalid(() => applySettingsChange(state,parse({ discoveryLimit:20 })));
  invalid(() => applySettingsChange(state,parse({ discoveryLimit:20,bookingAdvanceDays:2 })));
  assert.throws(() => applySettingsChange(state,{ ...command,revision:1 }),{ status:409 });
});
test('Copy approved values, preserve baseline and increment once per request', () => {
  const changes = { bookingMaxMinutes:150,discoveryLimit:4 };
  const request = parse(changes);
  const result = applySettingsChange(state,request);
  assert.deepEqual(changedValues(settingDefaults,result.values),changes);
  changes.discoveryLimit = 5;
  assert.equal(result.revision,1);
  assert.equal(result.values.discoveryLimit,4);
  assert.equal(request.changes.discoveryLimit,4);
  assert.equal(settingDefaults.discoveryLimit,20);
});
test('Snapshot model validates complete scalar data and rejects unknown fields', async () => {
  const snapshot = values => new PlatformSettings({ ...state,_id:'operational',values });
  await snapshot({ ...settingDefaults }).validate();
  await assert.rejects(snapshot({ ...settingDefaults,bookingLeadMinutes:'15' }).validate());
  await assert.rejects(snapshot({ ...settingDefaults,discoveryMaxRadiusKm:5 }).validate());
  await assert.rejects(snapshot({ ...settingDefaults,token:'no' }).validate());
});
test('Change model denies missing deltas and refuses to serialize internals', async () => {
  const record = { adminId:oid(),sessionId:oid(),revision:1,reason:'safety',requestId:command.requestId,
    before:{ ...settingDefaults },after:{ ...settingDefaults,bookingAdvanceDays:3 } };
  const change = new PlatformSettingChange(record);
  await change.validate();
  assert.equal(JSON.stringify(change),'{}');
  await assert.rejects(new PlatformSettingChange({ ...record,after:record.before }).validate());
  await assert.rejects(new PlatformSettingChange({ ...record,revision:0 }).validate());
});
test('Enforce unique version and actor request indexes and private read receipts', async () => {
  const keys = PlatformSettingChange.schema.indexes().filter(([,options]) => options.unique).map(([key]) => key);
  assert.deepEqual(keys,[{ revision:1 },{ adminId:1,requestId:1 }]);
  const row = new SettingsAccess({ adminId:oid(),sessionId:oid(),revision:0 });
  await row.validate();
  assert.equal(JSON.stringify(row),'{}');
  await assert.rejects(SettingsAccess.deleteMany({}),/append-only/);
  await assert.rejects(PlatformSettingChange.updateMany({},{ reason:'operations' }),/append-only/);
});
