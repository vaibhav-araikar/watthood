import test from 'node:test';
import assert from 'node:assert/strict';
import { settingDefaults } from '../src/utils/platformSettings.js';
import { settingsHttpEnabled, settingsPath, requestStatus, parseSettingsBody, bodyLimit,
  settingsFailure, settingsView, changeView } from '../src/utils/platformSettingsApi.js';
import { createControlledSettingsApp } from '../src/routes/platformSettings.routes.js';

const command = { revision:0,requestId:'a'.repeat(32),reason:'operations',changes:{ discoveryLimit:10 } };
const raw = JSON.stringify(command);
const event = { revision:1,reason:command.reason,changes:{ ...command.changes },changedAt:'2026-12-20T12:00:00.000Z' };
const snapshot = { revision:1,values:{ ...settingDefaults,...event.changes },canManage:false,history:[event] };
const parse = text => parseSettingsBody(Buffer.from(text));
const bad = fn => assert.throws(fn,{ status:400 });
const unavailable = fn => assert.throws(fn,{ status:503 });
function request(method='PATCH') {
  const headers = { host:'127.0.0.1:5300','x-watthood-settings':'1' };
  if (method === 'PATCH') Object.assign(headers,{ origin:'http://127.0.0.1:5300',
    'content-length':String(raw.length),'content-type':'application/json; charset=UTF-8' });
  return { method,headers,headersDistinct:{},originalUrl:settingsPath,
    socket:{ localAddress:'127.0.0.1',remoteAddress:'127.0.0.1',localPort:5300 } };
}
test('Require isolated settings database and both runtime switches',async () => {
  const env = { NODE_ENV:'test',PLATFORM_SETTINGS_TEST_ENABLED:'true',PLATFORM_SETTINGS_API_TEST_ENABLED:'true' };
  const db = 'wh_test_settings_'+'a'.repeat(20);
  assert.ok(settingsHttpEnabled(env,db));
  for (const key of Object.keys(env)) assert.equal(settingsHttpEnabled({ ...env,[key]:'false' },db),false);
  assert.equal(settingsHttpEnabled(env,'watthood_dev'),false);
  await assert.rejects(createControlledSettingsApp(),{ status:503 });
});
test('Only exact GET and PATCH requests are accepted',() => {
  for (const method of ['GET','PATCH']) assert.equal(requestStatus(request(method)),200);
  for (const method of ['HEAD','POST','OPTIONS','PUT','DELETE']) assert.equal(requestStatus(request(method)),404);
  for (const suffix of ['/','?','?revision=1','/export']) {
    assert.equal(requestStatus({ ...request(),originalUrl:settingsPath+suffix }),404);
  }
});
test('Reject origin mismatches, forwarded traffic, missing markers and remote sockets',() => {
  for (const [name,value] of Object.entries({ origin:undefined,host:'localhost:5300',forwarded:'value',
    'x-forwarded-port':'5300','x-watthood-settings':'0','sec-fetch-site':'cross-site' })) {
    const r = request();
    r.headers[name] = value;
    assert.equal(requestStatus(r),403);
  }
  for (const key of ['localAddress','remoteAddress','localPort']) {
    const r = request('GET');
    r.socket[key] = '192.0.2.1';
    assert.equal(requestStatus(r),403);
  }
});
test('GET allows a browser to omit Origin but cannot carry input',() => {
  const r = request('GET');
  r.headers.origin = 'http://other.invalid';
  assert.equal(requestStatus(r),403);
  delete r.headers.origin;
  r.headers['content-length'] = '0';
  assert.equal(requestStatus(r),200);
  r.headers['content-length'] = '1';
  assert.equal(requestStatus(r),400);
});
test('Reject duplicate credentials and ambiguous request framing',() => {
  for (const name of ['authorization','origin','host','content-type','content-length','x-watthood-settings']) {
    const r = request();
    r.headersDistinct[name] = ['a','b'];
    assert.equal(requestStatus(r),400);
  }
  for (const [key,value,status] of [['content-length','0',400],['content-length','1025',413],
    ['content-type','application/xml',415],['content-type','application/json;charset=UTF-16',415],
    ['content-encoding','gzip',415],['transfer-encoding','chunked',400]]) {
    const r = request();
    r.headers[key] = value;
    assert.equal(requestStatus(r),status);
  }
});
test('Accept a valid command with ordinary JSON whitespace',() => {
  assert.deepEqual(parse(JSON.stringify(command,null,2)),command);
  assert.deepEqual(parse(raw),command);
});
test('Reject duplicate properties at both levels even when the final value is valid',() => {
  for (const body of [raw.replace('{','{"revision":1,'),raw.replace('{','{"changes":{},'),
    raw.replace('"discoveryLimit":','"discoveryLimit":2,"discoveryLimit":'),
    raw.replace('revision',String.raw`revis\u0069on`)]) bad(() => parse(body));
});
test('Reject numeric rounding, exponent notation and negative zero',() => {
  for (const n of ['10.0000000000000001','1e1','10.0']) bad(() => parse(raw.replace(':10',':'+n)));
  bad(() => parse(raw.replace(':0',':-0')));
});
test('Reject malformed input, invalid UTF-8 and overlong JSON',() => {
  for (const text of ['','null','[]','true','{',raw+raw]) bad(() => parse(text));
  bad(() => parseSettingsBody(Buffer.from([255])));
  assert.throws(() => parseSettingsBody(Buffer.alloc(bodyLimit+1)),{ status:413 });
});
test('Reject identity overrides, admin grants, fees and secret fields',() => {
  for (const key of ['adminId','sessionId','role','canManage','platformFeePaise','token','__proto__']) {
    bad(() => parse(JSON.stringify({ ...command,[key]:1 })));
    bad(() => parse(JSON.stringify({ ...command,changes:{ [key]:2 } })));
  }
});
test('Return a minimal baseline snapshot and strip internal metadata at each level',() => {
  const baseline = { revision:0,values:settingDefaults,canManage:true,history:[] };
  assert.deepEqual(settingsView(baseline),baseline);
  const result = settingsView({ ...snapshot,adminId:'hidden',history:[{ ...event,sessionId:'hidden',requestId:'hidden' }] });
  assert.deepEqual(result,snapshot);
  result.values.discoveryLimit = 30;
  assert.equal(snapshot.values.discoveryLimit,10);
});
test('Reject inconsistent history, unexpected settings and invalid dates',() => {
  for (const patch of [{ canManage:'true' },{ revision:3 },{ history:[] },{ values:settingDefaults },
    { values:{ ...snapshot.values,token:'hidden' } },{ history:[{ ...event,revision:2 }] },
    { history:[{ ...event,changedAt:'yesterday' }] },{ history:[{ ...event,reason:'hidden' }] }]) {
    unavailable(() => settingsView({ ...snapshot,...patch }));
  }
});
test('Support ten most recent changes with the most recent value winning',() => {
  const history = Array.from({ length:10 },(_,i) => ({ ...event,revision:13-i,changes:{ discoveryLimit:10+i } }));
  assert.deepEqual(settingsView({ ...snapshot,revision:13,history }).history,history);
  unavailable(() => settingsView({ ...snapshot,revision:13,history:history.reverse() }));
});
test('Receipt must match the exact requested change, reason and revision',() => {
  assert.deepEqual(changeView({ ...event,adminId:'hidden',requestId:'hidden' },command),event);
  for (const patch of [{ revision:2 },{ reason:'safety' },{ changes:{ discoveryLimit:4 } },{ changes:{} }]) {
    unavailable(() => changeView({ ...event,...patch },command));
  }
});
test('Use fixed failure messages without raw exception details',() => {
  assert.deepEqual(settingsFailure(500),settingsFailure(503));
  assert.deepEqual(settingsFailure({ message:'secret' }),settingsFailure(503));
  for (const status of [400,401,403,404,409,413,415,429,503]) {
    assert.equal(settingsFailure(status).status,status);
    assert.equal(settingsFailure(status).body.success,false);
  }
});
