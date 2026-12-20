import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePage,queryFor,pageSize,loadAudit,clock,date,safeMessage,validKey,path } from '../src/audit/auditDashboard.js';

const state = { area:'all',hours:24,cursors:[] };
const cursor = 'abc.'+'b'.repeat(43);
const until = '2026-12-19T20:00:00.000Z', from = '2026-12-18T20:00:00.000Z';
const ref = n => String(n).padStart(22,'A');
function fixture(n=1) {
  const items = Array.from({ length:Math.min(n,pageSize) },(_,i) => ({
    event:ref(i),actor:ref(67),at:until,area:'access',action:'admin.login',target:null,rapidReadActor:false
  }));
  return { success:true,data:{ from,until,total:n,area:'all',items,
    signals:{ sensitiveReads:0,suspensions:0,rapidReadActors:0 },nextCursor:n>pageSize ? cursor : null } };
}
function bad(fields,query=state) {
  const body = fixture();
  Object.assign(body.data,fields);
  assert.throws(() => parsePage(body,query));
}

test('First request sends only approved filters and a fixed limit', () => {
  assert.deepEqual(queryFor({ ...state,adminId:23 }),{ area:'all',hours:24,limit:8 });
  for (const fields of [{ area:'__proto__' },{ hours:'24' },{ hours:12 },{ area:'admin' }]) {
    assert.throws(() => queryFor({ ...state,...fields }));
  }
});
test('Page requests send only the latest valid cursor', () => {
  assert.deepEqual(queryFor({ ...state,cursors:[cursor] }),{ cursor });
  for (const cursors of [[cursor,cursor],['bad'],null]) assert.throws(() => queryFor({ ...state,cursors }));
});
test('Empty pages are allowed with no continuation', () => {
  assert.deepEqual(parsePage(fixture(0),state).items,[]);
  bad({ total:0,items:[],nextCursor:cursor });
});
test('A fresh page discards private fields from every layer', () => {
  const body = fixture();
  body.data.reason = body.data.items[0].sessionId = body.data.signals.secret = 'never-display';
  const page = parsePage(body,state);
  assert.equal(page.items[0].label,'Admin signed in');
  assert.ok(!JSON.stringify(page).includes('never-display'));
});
test('Reject raw identifiers, foreign actions, private text and nonboolean flags', () => {
  for (const fields of [{ actor:'a'.repeat(24) },{ action:'toString' },{ action:'review.inspect' },
    { area:'other' },{ target:ref(4) },{ rapidReadActor:'false' },{ event:'raw' },{ rapidReadActor:true }]) {
    bad({ items:[{ ...fixture().data.items[0],...fields }] });
  }
});
test('Reject malformed pages, reversed order, duplicate events and bad times', () => {
  const body = fixture(2);
  const [a,b] = body.data.items;
  for (const items of [[a,a],[{ ...a,at:from },b],[{ ...a,at:'yesterday' },b]]) bad({ total:2,items });
  for (const fields of [{ total:1.2 },{ total:8001 },{ from:until },{ until:null },{ area:'access' },
    { nextCursor:cursor },{ total:9 },{ items:null }]) bad(fields);
});
test('Area filter preserves security signals across areas', () => {
  const body = fixture();
  body.data.area = 'reviews';
  body.data.signals = { sensitiveReads:8,rapidReadActors:1,suspensions:3 };
  const filter = { ...state,area:'reviews' };
  assert.throws(() => parsePage(body,filter));
  Object.assign(body.data.items[0],{ area:'reviews',action:'review.inspect',target:ref(42),rapidReadActor:true });
  const page = parsePage(body,filter);
  assert.equal(page.sensitiveReads,8);
  assert.equal(page.items[0].label,'Review inspected');
  assert.ok(page.items[0].rapidReadActor);
});
test('Rapid reads require at least five sensitive reads per flagged admin', () => {
  bad({ signals:{ sensitiveReads:1,rapidReadActors:1,suspensions:0 } });
  bad({ signals:{ sensitiveReads:0,rapidReadActors:0,suspensions:-1 } });
});
test('Reject inconsistent continuations and cursor loops', () => {
  const first = parsePage(fixture(9),state);
  const next = { ...state,cursors:[cursor],snapshot:first.snapshot };
  const last = fixture();
  last.data.total = 9;
  last.data.items[0].event = ref(8);
  assert.equal(parsePage(last,next).nextCursor,null);
  assert.throws(() => parsePage(last,{ ...next,snapshot:'changed' }));
  bad({ total:9,signals:{ sensitiveReads:1,suspensions:0,rapidReadActors:0 } },next);
  bad({ total:9,nextCursor:cursor },next);
  assert.throws(() => parsePage(fixture(17),{ ...next,snapshot:parsePage(fixture(17),state).snapshot }));
});
test('Time labels use Indian time even across midnight', () => {
  assert.equal(clock(until),'01:30:00');
  assert.equal(date(until),'20 Dec');
});
test('Refuse invalid links and avoid echoing exceptions', async () => {
  assert.equal(validKey('a'.repeat(64)),true);
  assert.equal(validKey('whadm_'+'f'.repeat(64)),false);
  await assert.rejects(loadAudit(state,'invalid'));
  assert.equal(safeMessage('private'),safeMessage(503));
  assert.match(safeMessage(409),/Refresh/);
  assert.match(safeMessage(429),/minute/);
});
test('Send private headers to a fixed same-origin endpoint without cookies or caching', async t => {
  const key = 'b'.repeat(64);
  const controller = new AbortController();
  t.mock.method(globalThis,'fetch',async (url,opts) => {
    assert.equal(url,path);
    assert.equal(url,'/api/v1/admin/audit/timeline');
    assert.equal(opts.method,'POST');
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.cache,'no-store');
    assert.equal(opts.mode,'same-origin');
    assert.equal(opts.signal,controller.signal);
    assert.equal(opts.headers.Authorization,'Bearer '+key);
    assert.equal(opts.headers['X-WattHood-Audit'],'1');
    assert.deepEqual(JSON.parse(opts.body),queryFor(state));
    return { status:200,json:async () => fixture() };
  });
  assert.equal((await loadAudit(state,key,controller.signal)).total,1);
});
test('Do not consume or display server error bodies', async t => {
  let parsed = false;
  t.mock.method(globalThis,'fetch',async () => ({ status:403,json:() => { parsed = true; } }));
  await assert.rejects(loadAudit(state,'b'.repeat(64)),{ status:403 });
  assert.ok(!parsed);
});
