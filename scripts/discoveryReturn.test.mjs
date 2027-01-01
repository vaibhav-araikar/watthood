import test from 'node:test';
import assert from 'node:assert/strict';
import { afterSignIn, discoveryReturn, fromProtectedPage } from '../frontend/src/utils/discoveryReturn.js';

const nearby = { findCharger: true };
const home = { to: '/', state: null };
const discovery = { to: '/discover', state: null };

for (const path of ['/discover', '/DISCOVER', '/Discover/', '/discover//']) {
  test('protected discovery entry ' + path, () => {
    assert.deepEqual(fromProtectedPage(path), nearby);
  });
}
test('other entries never inherit a nearby request', () => {
  for (const path of ['/', '/bookings', '/discover/nearby', '/admin', '/discoveries',
    '/login', '/account', '/discoVer%2F', 'discover', '//discover', null, ['/discover']]) {
    assert.equal(fromProtectedPage(path), null);
  }
});
test('reject full URLs, query strings and fragments', () => {
  for (const path of ['https://example.test/discover', '/discover?area=sample', '/discover#test', '/discover\n']) {
    assert.equal(fromProtectedPage(path), null);
  }
});
test('regular sign-in opens home', () => {
  assert.deepEqual(afterSignIn(true, undefined), home);
});
test('direct verified sign-in returns to the requested finder', () => {
  assert.deepEqual(afterSignIn(true, fromProtectedPage('/discover')), discovery);
});
test('first verification without a search still opens home', () => {
  const verify = afterSignIn(false, null);
  assert.deepEqual(verify, { to: '/verify', state: null });
  assert.deepEqual(afterSignIn(true, verify.state), home);
});
test('unverified accounts must verify even after a finder request', () => {
  for (const value of [false, null, undefined, 1, 'true', {}, []]) {
    assert.deepEqual(afterSignIn(value, nearby), { to: '/verify', state: nearby });
  }
});
test('switches, browser state copies and verification retain one flag', () => {
  let state = fromProtectedPage('/discover');
  for (let i = 0; i < 5; i++) state = discoveryReturn(structuredClone(state));
  const verify = afterSignIn(false, state);
  assert.deepEqual(afterSignIn(true, structuredClone(verify.state)), discovery);
});
test('return flag is consumed on arrival', () => {
  assert.deepEqual(afterSignIn(true, afterSignIn(true, nearby).state), home);
});
test('reject ambiguous flags', () => {
  for (const flag of [0, 1, 'true', false, 'yes', {}, [], null, undefined]) {
    assert.deepEqual(afterSignIn(true, { findCharger: flag }), home);
  }
});
test('ignore nested, inherited and array flags', () => {
  for (const state of [{ state: nearby }, Object.create(nearby), Object.assign([], nearby), 'findCharger']) {
    assert.equal(discoveryReturn(state), null);
  }
});
test('unknown destinations never select a target', () => {
  for (const redirect of ['https://example.test', '//example.test', '/admin', '/discover']) {
    assert.deepEqual(afterSignIn(true, { redirect, to: redirect, returnTo: redirect }), home);
  }
});
test('drop extra data without modifying the incoming object', () => {
  const state = Object.freeze({ ...nearby, email: 'member@example.test', otp: 'test',
    location: { query: 'sample' }, to: '/account' });
  assert.deepEqual(discoveryReturn(state), nearby);
  assert.notEqual(discoveryReturn(state), state);
  assert.deepEqual(afterSignIn(false, state), { to: '/verify', state: nearby });
  assert.deepEqual(afterSignIn(true, state), discovery);
});
test('returned choice is immutable', () => {
  const intent = discoveryReturn(nearby);
  assert.ok(Object.isFrozen(intent));
  assert.throws(() => { intent.findCharger = false; }, TypeError);
});
