import test from 'node:test';
import assert from 'node:assert/strict';
import { validKey,snapshot,mayEdit,receipt,inspectDraft,formValues,prepare,reapply,safeMessage,
  exchange,path } from '../src/settings/settingsDashboard.js';

const values = { discoveryRadiusKm:10,discoveryMaxRadiusKm:50,discoveryLimit:20,
  bookingAdvanceDays:7,bookingLeadMinutes:15,bookingMaxMinutes:480 };
const current = { revision:0,canManage:true,values,history:[] };
const wire = data => ({ success:true,data });
const id = 'a'.repeat(32);
const draft = formValues({ ...values,discoveryRadiusKm:12 });
const command = prepare(current,draft,'operations',id);
const event = { revision:1,reason:'operations',changes:{ discoveryRadiusKm:12 },changedAt:'2026-12-20T23:00:00.000Z' };
const next = { ...current,values:{ ...values,...event.changes },revision:1,history:[event] };

test('Only a disposable lowercase preview key can open the dashboard',() => {
  assert.equal(validKey(id+id),true);
  for (const key of [id,id+id+'1',(id+id).toUpperCase(),null,123,{},'whadm_'+id]) assert.equal(validKey(key),false);
});
test('Validate baseline and updated snapshots without changing the input',() => {
  for (const data of [current,next]) {
    const parsed = snapshot(wire(data));
    assert.deepEqual(parsed,data);
    assert.notEqual(parsed.values,data.values);
    assert.notEqual(parsed.history,data.history);
  }
});
test('Reject private fields, missing values, malformed role and inconsistent revisions',() => {
  for (const diff of [{ adminId:id },{ canManage:'true' },{ revision:-1 },{ revision:501 },
    { values:{ ...values,fee:0 } },{ values:{} },{ values:{ ...values,discoveryLimit:12 } }]) {
    assert.throws(() => snapshot(wire({ ...current,...diff })));
  }
  assert.throws(() => snapshot({ ...wire(current),sessionId:id }));
  assert.throws(() => snapshot({ success:false,data:current }));
});
test('Reject incomplete, irrelevant and malformed change history',() => {
  for (const history of [[],[event,event],[{ ...event,revision:2 }],[{ ...event,changedAt:'yesterday' }],
    [{ ...event,requestId:id }],[{ ...event,reason:'payment' }],[{ ...event,changes:{ discoveryRadiusKm:10 } }],
    [{ ...event,changes:{ discoveryRadiusKm:15 } }]]) assert.throws(() => snapshot(wire({ ...next,history })));
});
test('Accept a ten-entry window with older edits outside the visible history',() => {
  const history = Array.from({ length:10 },(_,i) =>
    ({ ...event,revision:11-i,changes:{ discoveryRadiusKm:12+i%2 } }));
  const data = { ...next,revision:11,values:{ ...next.values,bookingLeadMinutes:25 },history };
  assert.deepEqual(snapshot(wire(data)),data);
  assert.throws(() => snapshot(wire({ ...data,history:history.reverse() })));
});
test('Read-only users and exhausted revisions cannot prepare edits',() => {
  for (const state of [{ ...current,canManage:false },{ ...next,revision:500 }]) {
    assert.equal(mayEdit(state),false);
    assert.throws(() => prepare(state,draft,'safety',id));
  }
});
test('Only changed numeric values enter an immutable retry request',() => {
  assert.deepEqual(command,{ revision:0,changes:{ discoveryRadiusKm:12 },reason:'operations',requestId:id });
  assert.throws(() => { command.changes.discoveryRadiusKm = 40; });
  assert.throws(() => { command.requestId = 'b'.repeat(32); });
  assert.notEqual(prepare(current,draft,'safety').requestId,prepare(current,draft,'safety').requestId);
});
test('Reject unchanged drafts, invalid reasons, extra fields and invalid request IDs',() => {
  assert.throws(() => prepare(current,formValues(values),'safety',id));
  for (const reason of ['','toString','fees',null]) assert.throws(() => prepare(current,draft,reason,id));
  assert.throws(() => prepare(current,{ ...draft,canManage:true },'safety',id));
  assert.throws(() => prepare(current,draft,'correction','123'));
});
test('Check whole numbers, allowed ranges and time increments',() => {
  for (const [key,invalid] of Object.entries({ discoveryRadiusKm:['01','1.0','1e1',' 1','0',''],
    discoveryMaxRadiusKm:['51'],discoveryLimit:['-1','5.5'],bookingAdvanceDays:['8'],
    bookingLeadMinutes:['10','16','125'],bookingMaxMinutes:['15','59','510'] })) {
    for (const raw of invalid) assert.ok(inspectDraft(values,{ ...draft,[key]:raw }).errors[key]);
  }
  assert.deepEqual(inspectDraft(values,{ ...draft,bookingLeadMinutes:'120',bookingMaxMinutes:'30' }).errors,{});
});
test('Check the radius relationship across changed and unchanged fields',() => {
  assert.throws(() => prepare(current,{ ...draft,discoveryMaxRadiusKm:'11' },'safety',id));
  assert.equal(prepare(current,{ ...draft,discoveryMaxRadiusKm:'12' },'safety',id).changes.discoveryMaxRadiusKm,12);
});
test('Reject mismatched reason, values, revision or private data in receipts',() => {
  assert.deepEqual(receipt(wire(event),command),event);
  for (const diff of [{ revision:2 },{ reason:'safety' },{ sessionId:id },{ changes:{ discoveryRadiusKm:13 } },
    { changes:{ discoveryRadiusKm:12,discoveryLimit:1 } }]) {
    assert.throws(() => receipt(wire({ ...event,...diff }),command));
  }
});
test('Restore only intended fields and revalidate against a newer maximum',() => {
  const latest = { ...next,values:{ ...values,discoveryMaxRadiusKm:11,discoveryLimit:33 } };
  const restored = reapply(latest,command);
  assert.equal(restored.discoveryLimit,'33');
  assert.equal(restored.discoveryRadiusKm,'12');
  assert.ok(inspectDraft(latest.values,restored).errors.discoveryRadiusKm);
  assert.throws(() => reapply(current,command));
  assert.throws(() => reapply({ ...next,canManage:false },command));
});
test('Skip an already applied draft after conflict recovery',() => {
  assert.equal(inspectDraft(next.values,reapply(next,command)).dirty,false);
});
test('Use the private same-origin API without caching, cookies or redirects',async t => {
  const key = id+id;
  t.mock.method(globalThis,'fetch',async (url,options) => {
    assert.equal(url,path);
    assert.equal(options.headers.Authorization,'Bearer '+key);
    assert.equal(options.headers['X-WattHood-Settings'],'1');
    assert.equal(options.mode,'same-origin');
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    if (options.method === 'PATCH') {
      assert.equal(options.body,JSON.stringify(command));
      return Response.json(wire(event));
    }
    assert.equal(options.method,'GET');
    assert.equal(options.body,undefined);
    return Response.json(wire(current));
  });
  assert.deepEqual(await exchange(key),current);
  assert.deepEqual(await exchange(key,undefined,command),event);
});
test('Do not expose raw HTTP failures or accept non-JSON success',async t => {
  t.mock.method(globalThis,'fetch',async () => new Response('private detail',{ status:429 }));
  await assert.rejects(exchange(id+id),{ status:429,message:'Settings unavailable' });
  assert.match(safeMessage(429),/minute/);
  assert.doesNotMatch(safeMessage('private detail'),/private/);
  globalThis.fetch.mock.mockImplementation(async () => new Response(JSON.stringify(wire(current))));
  await assert.rejects(exchange(id+id));
});
