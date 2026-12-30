// Run from a checkout with Node 24+ and no Expo or server dependencies.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  active, canShowGate, chargers, clock, filters, matches, palette, price, slots, transition,
} from '../mobile/src/demo.ts';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const ask = { kind: 'request', actor: 'driver', id: 'grove', start: 10 };
const requested = transition(null, ask);
const act = (b, kind, actor = 'host', revision = b?.revision) => transition(b, { kind, actor, revision });
const confirmed = act(requested, 'accept');
const declined = act(requested, 'reject');
const cancelled = act(confirmed, 'cancel', 'driver');

test('browse all three distinct sample stations', () => {
  assert.equal(new Set(chargers.map(c => c.id)).size, 3);
  assert.deepEqual(matches('All'), chargers);
});
test('connector and price filters include the boundary', () => {
  assert.deepEqual(filters.map(f => matches(f).map(c => c.id)), [
    ['grove', 'bay', 'terrace'], ['grove', 'terrace'], ['bay'], ['grove', 'terrace'],
  ]);
  assert.deepEqual(matches('other'), []);
});
test('rupee rates use integer paise', () => {
  assert.deepEqual(chargers.map(c => price(c.paise)), ['₹8.50', '₹14.00', '₹10.00']);
  for (const p of [0, NaN, -1, 12.2, Infinity, '1']) assert.throws(() => price(p));
});
test('sample times are one-hour daytime slots', () => {
  assert.deepEqual(slots.map(t => [clock(t), clock(t + 1)]),
    [['10 AM', '11 AM'], ['2 PM', '3 PM'], ['5 PM', '6 PM']]);
});
test('requests retain the chosen station and time', () => {
  for (const charger of chargers) for (const start of slots) {
    assert.deepEqual(transition(null, { ...ask, id: charger.id, start }),
      { charger, start, status: 'requested', revision: 1 });
  }
});
test('only valid driver requests create a record', () => {
  for (const patch of [{actor:'host'}, {actor:'other'}, {start:9}, {start:'10'}, {id:'absent'}]) {
    assert.equal(transition(null, { ...ask, ...patch }), null);
  }
});
test('unknown actions and orphan responses are inert', () => {
  assert.equal(act(null,'accept'), null);
  assert.equal(act(requested,'other'), requested);
});
test('no duplicate request while waiting or confirmed', () => {
  for (const b of [requested, confirmed]) {
    assert.ok(active(b));
    assert.equal(transition(b, ask), b);
    assert.equal(transition(b, {...ask, id:'bay'}), b);
  }
});
test('only host can accept or decline', () => {
  for (const who of ['driver', 'other']) for (const what of ['accept', 'reject']) {
    assert.equal(act(requested, what, who), requested);
  }
  assert.equal(confirmed.status, 'confirmed');
  assert.equal(declined.status, 'rejected');
  assert.equal(requested.status, 'requested');
});
test('replayed or stale approvals cannot change a booking', () => {
  assert.equal(act(requested, 'accept', 'host', 0), requested);
  assert.equal(act(confirmed, 'accept'), confirmed);
  assert.equal(act(confirmed, 'reject'), confirmed);
  assert.equal(act(confirmed, 'cancel', 'driver', requested.revision), confirmed);
});
test('driver can cancel before acceptance', () => {
  assert.equal(act(requested,'cancel','driver').status, 'cancelled');
  assert.equal(act(requested,'cancel'), requested);
});
test('either party can cancel a confirmed booking', () => {
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(act(confirmed,'cancel').status, 'cancelled');
  assert.equal(act(confirmed,'cancel','other'), confirmed);
});
test('terminal states stay closed, new request gets a new revision', () => {
  for (const b of [cancelled, declined]) {
    assert.equal(active(b), false);
    for (const k of ['reject','accept','cancel']) assert.equal(act(b,k),b);
    const next = transition(b, {...ask, id:'bay'});
    assert.equal(next.charger.id, 'bay');
    assert.ok(next.revision > b.revision);
    assert.equal(act(next,'accept','host',requested.revision),next);
  }
});
test('entrance withheld from pending, rejected, cancelled and absent bookings', () => {
  for (const b of [null, requested, declined, cancelled]) assert.equal(canShowGate(b,'driver',9), false);
});
test('the driver reveal is unavailable in host mode', () => {
  for (const role of ['host', 'guest', null]) assert.equal(canShowGate(confirmed,role,9), false);
  assert.equal(canShowGate(confirmed,'driver',9), true);
});
test('sample window opens at start minus 24 hours and closes exactly at end', () => {
  for (const start of slots) {
    const b = act(transition(null,{...ask,start}),'accept');
    for (const t of [start-24, start-0.01, start, start+0.99]) assert.equal(canShowGate(b,'driver',t),true);
    for (const t of [start-24.01,start+1,start+2,NaN,Infinity,'9']) assert.equal(canShowGate(b,'driver',t),false);
  }
  assert.equal(canShowGate({...confirmed,start:8},'driver',9),false);
});
test('public station fixtures contain only display properties', () => {
  for (const row of chargers) assert.deepEqual(Object.keys(row).sort(), ['area','id','km','kw','name','paise','plug','type']);
});
test('booking flow has no network, phone dialer, native location, or browser wrapper', () => {
  for (const p of ['src/demo.ts','src/Preview.tsx','src/Art.tsx','app/index.tsx','app/_layout.tsx']) {
    assert.doesNotMatch(read('mobile/'+p), /https?:|tel:|mailto:|WebView|WebSocket|\bfetch\s*\(|expo-location|AsyncStorage|localStorage|XMLHttpRequest|process\.env/i);
  }
});
test('preview identifier and blocked Android permissions', () => {
  const config = JSON.parse(read('mobile/app.json')).expo;
  assert.equal(config.android.package, 'world.watthood.preview');
  assert.equal(config.android.permissions,undefined);
  for (const name of ['RECORD_AUDIO','READ_CONTACTS','CAMERA','ACCESS_FINE_LOCATION','ACCESS_COARSE_LOCATION']) {
    assert.ok(config.android.blockedPermissions.includes('android.permission.'+name));
  }
});
test('Expo entry and local-only preview command are wired', () => {
  const pkg = JSON.parse(read('mobile/package.json'));
  assert.equal(pkg.private,true);
  assert.equal(pkg.main, 'expo-router/entry');
  assert.match(pkg.scripts.web, /--localhost/);
  assert.match(pkg.scripts['bundle:android'], /export --platform android/);
  assert.match(read('mobile/app/index.tsx'), /src\/Preview/);
});
test('Electric Forest colors agree with the web design tokens', () => {
  const tokens = read('shared/design-tokens/tokens.js');
  for (const [key,value] of Object.entries(palette)) {
    if (key !== 'warn' && key !== 'danger') assert.ok(tokens.includes(value));
  }
});
