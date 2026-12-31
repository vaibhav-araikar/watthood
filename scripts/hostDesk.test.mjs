// Local scheduling and UI state. No credentials, listeners or API.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chargerLabel, createHostDesk, filterChargers, orderedRequests, parseDeskPage,
} from '../frontend/src/utils/hostDesk.js';

const at = Date.parse('2026-12-31T06:00:00Z');
const time = minutes => new Date(at + minutes * 60000).toISOString();
const sample = {
  id: 'a'.repeat(24), chargerId: 'c'.repeat(24), status: 'requested', revision: 2,
  connector: 'type2', powerKW: 7.4, pricePerKWhPaise: 850, currency: 'INR',
  startsAt: time(60), endsAt: time(120), responseDeadline: time(15),
};
const page = (changes = {}, nextCursor = null) => ({ bookings: [{ ...sample, ...changes }], nextCursor });
const none = { bookings: [], nextCursor: null };
const ok = { id: sample.id, status: 'confirmed', revision: 3 };
const failure = status => { throw Object.assign(Error('private input'), { response: { status } }); };
function make(...responses) {
  const calls = [];
  const h = { now: at, calls };
  h.model = createHostDesk((op, args, signal) => {
    calls.push({ op, args, signal });
    assert.ok(responses.length);
    const next = responses.shift();
    return typeof next === 'function' ? next() : next;
  }, state => { h.view = state; }, 'requested', () => h.now);
  h.review = (action = 'accept') => {
    h.model.review(sample.id, action);
    return h.view.review;
  };
  return h;
}
test('only approved card fields reach the host list', () => {
  const result = parseDeskPage(page({address:'private', vehicleId:'private', driver:'private',
    phone:'private', location:'private', token:'private'}), 'requested');
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.equal(result.bookings[0].chargerId, sample.chargerId);
  assert.equal(chargerLabel(sample.chargerId), 'Charger · CCCCCCCC');
  assert.equal(chargerLabel('private'), 'Charger unavailable');
});
test('invalid terms never enter a decision', () => {
  for (const invalid of [{currency:'USD'}, {pricePerKWhPaise:0}, {pricePerKWhPaise:10001}, {powerKW:501},
    {powerKW:0}, {chargerId:'unknown'}, {connector:'toString'}, {connector:'other'}, {revision:0.5},
    {status:'confirmed'}, {responseDeadline:'bad'}, {endsAt:time(59)}]) {
    assert.throws(() => parseDeskPage(page(invalid), 'requested'));
  }
  assert.throws(() => parseDeskPage({bookings:[sample, sample], nextCursor:null}, ''));
});
test('active requests come first by earliest response or slot boundary, without mutation', () => {
  const items = [sample, {...sample, responseDeadline:time(-1)}, {...sample, startsAt:time(3)}];
  assert.deepEqual(orderedRequests(items, at), [items[2], items[0], items[1]]);
  assert.equal(items[0], sample);
});
test('only approved chargers enter operational filters', () => {
  for (const availabilityStatus of ['available','occupied','offline','maintenance']) {
    const list = ['approved','draft','suspended','pending_review','rejected'].map(status => ({ status, availabilityStatus }));
    assert.deepEqual(filterChargers(list, availabilityStatus), [list[0]]);
    for (const c of list) assert.deepEqual(filterChargers(list, c.status), [c]);
    assert.equal(filterChargers(list, 'all').length, 5);
    assert.throws(() => filterChargers(list, '__proto__'));
  }
});
test('initial request is always host scoped', async () => {
  const h = make(page());
  await h.model.load();
  assert.deepEqual(h.calls[0].args, { as:'host', status:'requested', limit:20 });
  assert.equal(h.view.phase, 'ready');
});
for (const [action, status] of [['accept','confirmed'],['reject','rejected'],['cancel','cancelled']]) {
  test(action + ' requires a second action, carries the displayed revision, then reloads history', async () => {
    const h = make(page(), {...ok, status}, none);
    await h.model.load();
    const intent = h.review(action);
    assert.equal(h.calls.length, 1);
    await h.model.confirm(intent);
    assert.deepEqual(h.calls.map(c=>c.op), ['history','hostAction','history']);
    assert.deepEqual(h.calls[1].args, {id:sample.id,revision:2,action});
    assert.ok(h.view.notice);
    assert.deepEqual(h.view.rows, []);
  });
}
test('a dismissed or replaced decision cannot be confirmed', async () => {
  const h = make(page());
  await h.model.load();
  const first = h.review();
  const second = h.review('reject');
  await h.model.confirm(first);
  h.model.review(null);
  await h.model.confirm(second);
  await h.model.confirm(null);
  assert.equal(h.calls.length, 1);
});
test('deadline crossed between review and confirm blocks the write', async () => {
  const h = make(page());
  await h.model.load();
  const intent = h.review();
  h.now += 900000;
  await h.model.confirm(intent);
  assert.equal(h.calls.length, 1);
  assert.match(h.view.error, /deadline/);
});
test('a confirmed slot cannot be cancelled once it has started', async () => {
  const h = make(page({status:'confirmed', startsAt:time(0)}));
  await h.model.load('confirmed');
  assert.equal(h.review('cancel'), null);
  assert.equal(h.calls.length, 1);
});
test('a slow save holds refresh, status switches and a second confirmation', async () => {
  const gate = Promise.withResolvers();
  const h = make(page(), gate.promise, none);
  await h.model.load();
  const intent = h.review();
  const save = h.model.confirm(intent);
  await h.model.confirm(intent);
  await h.model.load('completed');
  await h.model.more();
  assert.equal(h.view.phase, 'saving');
  assert.equal(h.calls.length, 2);
  gate.resolve(ok);
  await save;
  assert.equal(h.calls.length, 3);
  assert.equal(h.calls[2].args.status, 'requested');
});
test('save success survives a separate list failure and retry does not resubmit', async () => {
  const h = make(page(), ok, () => failure(503), none);
  await h.model.load();
  await h.model.confirm(h.review());
  assert.equal(h.view.notice, 'Booking accepted.');
  assert.match(h.view.error, /load bookings/);
  assert.equal(h.view.phase, 'failed');
  await h.model.load();
  assert.equal(h.view.error, '');
  assert.equal(h.calls.filter(c=>c.op==='hostAction').length, 1);
});
test('conflicts and unknown results block further decisions until a fresh read', async () => {
  for (const result of [() => failure(409), () => failure(403), () => failure(500), {...ok,revision:4}, {...ok,id:null}]) {
    const h = make(page(), result, none);
    await h.model.load();
    const intent = h.review();
    await h.model.confirm(intent);
    await h.model.confirm(intent);
    assert.equal(h.calls.length, 2);
    assert.equal(h.view.phase, 'failed');
    assert.equal(h.view.rows.length, 0);
    assert.doesNotMatch(h.view.error, /private input/);
    assert.equal(h.view.notice, '');
    await h.model.load();
    assert.equal(h.view.phase, 'ready');
  }
});
test('a late page from a previous filter cannot replace new results', async () => {
  const gate = Promise.withResolvers();
  const h = make(gate.promise, page({status:'confirmed'}));
  const older = h.model.load();
  await h.model.load('confirmed');
  gate.resolve(page());
  await older;
  assert.ok(h.calls[0].signal.aborted);
  assert.equal(h.view.rows[0].status, 'confirmed');
});
test('back-forward restore clears review and fetches a new revision', async () => {
  const h = make(page(), page({revision:3}));
  await h.model.load();
  const intent = h.review();
  h.model.suspend();
  assert.deepEqual(h.view.rows, []);
  assert.equal(h.view.review, null);
  await h.model.resume();
  await h.model.confirm(intent);
  assert.equal(h.calls.length, 2);
  assert.equal(h.review().revision, 3);
});
test('return before an in-flight write settles causes a single reload', async () => {
  const gate = Promise.withResolvers();
  const h = make(page(), gate.promise, none);
  await h.model.load();
  const save = h.model.confirm(h.review());
  h.model.suspend();
  await h.model.resume();
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].signal.aborted, false);
  gate.resolve(ok);
  await save;
  assert.equal(h.calls.length, 3);
  assert.equal(h.view.phase, 'ready');
});
test('hidden tab delays the follow-up read until return', async () => {
  const gate = Promise.withResolvers();
  const h = make(page(), gate.promise, none);
  await h.model.load();
  const save = h.model.confirm(h.review());
  h.model.suspend();
  gate.resolve(ok);
  await save;
  assert.equal(h.calls.length, 2);
  await h.model.resume();
  assert.equal(h.calls.length, 3);
  assert.equal(h.view.notice, 'Booking accepted.');
});
test('unmount isolates late reads and writes from the next session', async () => {
  for (const write of [true, false]) {
    const gate = Promise.withResolvers();
    const h = make(...(write ? [page()] : []), gate.promise);
    if (write) await h.model.load();
    const pending = write ? h.model.confirm(h.review()) : h.model.load();
    const before = h.view;
    h.model.close();
    gate.resolve(write ? ok : page());
    await pending;
    assert.equal(h.view, before);
    assert.ok(h.calls.at(-1).signal.aborted);
  }
});
test('pagination retains scope, merges repeated ids and refuses a cursor cycle', async () => {
  const h = make(page({},'abc'),page({revision:3},'def'),page({},'abc'));
  await h.model.load();
  await h.model.more();
  assert.deepEqual(h.calls[1].args, {as:'host',status:'requested',limit:20,cursor:'abc'});
  assert.equal(h.view.rows.length, 1);
  assert.equal(h.view.rows[0].revision, 3);
  await h.model.more();
  assert.equal(h.view.phase, 'failed');
});
