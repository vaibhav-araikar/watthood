import assert from 'node:assert/strict';
import test from 'node:test';
import { auditHttpEnabled, auditPath, bodyLimit, requestStatus, parseAuditBody, auditFailure,
  auditView } from '../src/utils/adminAuditApi.js';
import { auditSources, auditQuery, auditPage } from '../src/utils/adminAuditTimeline.js';

const db = 'wh_test_audit_' + 'a'.repeat(20);
const binding = [db, 'a'.repeat(24), 'b'.repeat(24)];
const parse = s => parseAuditBody(Buffer.from(s));
const invalid = fn => assert.throws(fn,{ status: 400 });
const unavailable = fn => assert.throws(fn,{ status: 503 });
function request() {
  return { method:'POST',originalUrl:auditPath,headersDistinct:{},
    socket: { localAddress:'127.0.0.1',remoteAddress:'127.0.0.1',localPort:5179 },
    headers: { host:'127.0.0.1:5179',origin:'http://127.0.0.1:5179','x-watthood-audit':'1',
      'content-type':'application/json; charset=UTF-8','content-length':'2' } };
}
function fixture(limit = 10) {
  const now = Date.now();
  const data = Object.fromEntries(Object.keys(auditSources).map(k => [k,[]]));
  data.adminAuditLogs = ['admin.login','admin.logout'].map((action,i) => ({
    _id:String(i).repeat(24),adminId:binding[1],sessionId:binding[2],action,createdAt:new Date(now - 1000 + i)
  }));
  return auditPage(data,db,binding,auditQuery({ limit },binding,now));
}

test('Both test switches and an isolated audit database are mandatory', () => {
  const env = { NODE_ENV:'test', ADMIN_AUDIT_TEST_ENABLED:'true', ADMIN_AUDIT_API_TEST_ENABLED:'true' };
  assert.equal(auditHttpEnabled(env,db),true);
  for (const key of Object.keys(env)) assert.equal(auditHttpEnabled({ ...env,[key]:'false' },db),false);
  assert.equal(auditHttpEnabled(env,'watthood_dev'),false);
});
test('Only exact POST path accepts JSON', () => {
  const req = request();
  assert.equal(requestStatus(req),200);
  for (const suffix of ['/','?limit=1','?','/export']) assert.equal(requestStatus({ ...req,originalUrl:auditPath+suffix }),404);
  for (const method of ['GET','OPTIONS','HEAD','PATCH']) assert.equal(requestStatus({ ...req,method }),404);
});
test('Loopback socket, exact origin and host, marker and no forwarding', () => {
  for (const [key,value] of Object.entries({ host:'localhost:5179',origin:undefined,forwarded:'x',
    'x-forwarded-for':'127.0.0.1','sec-fetch-site':'same-site','x-watthood-audit':'0' })) {
    const req = request();
    req.headers[key] = value;
    assert.equal(requestStatus(req),403);
  }
  for (const key of ['localAddress','remoteAddress','localPort']) {
    const req = request();
    req.socket[key] = '::1';
    assert.equal(requestStatus(req),403);
  }
});
test('Refuse duplicated credentials, ambiguous framing, compression and excess bytes', () => {
  for (const [key,value,expected] of [['content-type','text/json',415],['content-encoding','gzip',415],
    ['transfer-encoding','chunked',400],['content-length','0',400],['content-length','1025',413]]) {
    const req = request();
    req.headers[key] = value;
    assert.equal(requestStatus(req),expected);
  }
  const req = request();
  req.headersDistinct.authorization = ['first','second'];
  assert.equal(requestStatus(req),400);
});
test('Accept a default query and bounded filters', () => {
  assert.deepEqual(parse('{}'),{});
  const body = { area:'reviews',hours:168,limit:50 };
  assert.deepEqual(parse(JSON.stringify(body)),body);
});
test('Reject invalid JSON, duplicate keys, escaped keys and malformed UTF-8', () => {
  for (const text of ['', 'null','true','[]','{','{"area":"all","area":"access"}',
    '{"limit":1,"limit":2}',String.raw`{"\u0061rea":"all"}`]) invalid(() => parse(text));
  invalid(() => parseAuditBody(Buffer.from([255])));
  assert.throws(() => parseAuditBody(Buffer.alloc(bodyLimit+1)),{ status:413 });
});
test('Clients cannot set identity, snapshot offsets or internal fields', () => {
  for (const text of ['{"adminId":"test"}','{"offset":1}','{"limit":"1"}','{"hours":2}',
    '{"__proto__":{}}','{"area":{"$ne":null}}','{"cursor":"bad"}','{"area":"other"}']) invalid(() => parse(text));
});
test('Cursor is exclusive and the response validates its login binding', () => {
  const page = fixture(1);
  const cursor = page.nextCursor;
  assert.equal(parse(JSON.stringify({ cursor })).cursor,cursor);
  invalid(() => parse(JSON.stringify({ cursor,limit:1 })));
  assert.equal(auditView(page,binding).nextCursor,cursor);
  unavailable(() => auditView(page,[db,binding[1],'c'.repeat(24)]));
  unavailable(() => auditView({ ...page,nextCursor:cursor+'x' },binding));
});
test('Strip private fields from every level of a page', () => {
  const page = fixture();
  const source = structuredClone(page);
  source.adminId = binding[1];
  source.items[0].reason = 'private';
  source.signals.login = binding[2];
  assert.deepEqual(auditView(source,binding),page);
});
test('Reject raw identifiers, unapproved actions and misplaced targets', () => {
  for (const fields of [{ actor:binding[1] },{ target:'x'.repeat(22) },{ action:'review.inspect' },
    { event:'raw' },{ rapidReadActor:1 },{ at:'bad' },{ area:['access'] }]) {
    const page = fixture();
    Object.assign(page.items[0],fields);
    unavailable(() => auditView(page,binding));
  }
});
test('Reject inconsistent totals, signals, dates and reused event IDs', () => {
  const page = fixture();
  for (const fields of [{ total:1 }, { from:page.until }, { items:[page.items[0],page.items[0]] },
    { signals:{ ...page.signals,rapidReadActors:1 } },{ area:'analytics' },{ items:[...page.items].reverse() }]) {
    unavailable(() => auditView({ ...page,...fields },binding));
  }
});
test('Only fixed public error messages reach clients', () => {
  assert.deepEqual(auditFailure(500),auditFailure(503));
  assert.deepEqual(auditFailure({ message:'secret' }),auditFailure(503));
  assert.equal(auditFailure(409).body.success,false);
  assert.equal(auditFailure(429).status,429);
});
