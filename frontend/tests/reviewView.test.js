import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewPayload, reportPayload, parseProfile, parsePage, parseRating, validReceipt, safeError } from '../src/pages/reviews/reviewView.js';

const id = '0123456789abcdef01234567';
const row = { id, rating: 4, revision: 1 };
const session = { station: 'Cedar Court', endedAt: '2026-12-19T07:30:00Z', wh: 3500, rating: null, state: null };
const profile = { role: 'driver', sessionId: id, sessions: [session] };

test('Allow only whole ratings from one through five', () => {
  for (const n of [1,2,3,4,5]) assert.deepEqual(reviewPayload(n, ''), { rating: n, comment: '' });
  for (const n of [0,6,1.5,'4',true,undefined]) assert.throws(() => reviewPayload(n, ''));
});
test('Normalize optional plain text without expanding the request', () => {
  assert.deepEqual(reviewPayload(4, ' cafe\u0301\r\nFast '), { rating: 4, comment: 'café\nFast' });
});
test('Reject control characters and enforce Unicode comment limits', () => {
  assert.equal(reviewPayload(3, '🚗'.repeat(500)).comment.length, 1000);
  for (const text of ['x'.repeat(501), '\u0000', '\ud800', '\u202E', null]) assert.throws(() => reviewPayload(1, text));
});
test('Derive rating direction from the authenticated preview role', () => {
  assert.equal(parseProfile(profile).direction, 'host_to_driver');
  assert.equal(parseProfile({ ...profile, role: 'host' }).direction, 'driver_to_host');
  assert.throws(() => parseProfile({ ...profile, role: 'admin' }));
});
test('Keep only display fields in session history', () => {
  const sent = { ...session, rating: 5, state: 'pending' };
  assert.deepEqual(parseProfile({ ...profile, sessions: [{ ...sent, email: 'private', comment: 'secret' }] }).sessions, [sent]);
});
test('Reject malformed session data and inconsistent sent state', () => {
  for (const fields of [{ wh: -1 }, { station: '' }, { endedAt: 'invalid' }, { rating: 5 }, { state: 'published' }]) {
    assert.throws(() => parseProfile({ ...profile, sessions: [{ ...session, ...fields }] }));
  }
  assert.throws(() => parseProfile({ ...profile, sessionId: '../' }));
});
test('Keep unrated distinct from a score and validate precision', () => {
  assert.deepEqual(parseRating({ count: 0, average: null }), { count: 0, average: null });
  assert.equal(parseRating({ count: 4, average: 4.8 }).average, 4.8);
  for (const pair of [[0,0],[2,null],[4,4.55],[2,6],[-1,1]]) assert.throws(() => parseRating({ count: pair[0], average: pair[1] }));
});
test('Filter received review details and reject duplicate rows', () => {
  assert.deepEqual(parsePage({ items: [{ ...row, name: 'private', comment: 'hidden' }], next: null }).items, [row]);
  assert.throws(() => parsePage({ items: [row, row], next: null }));
  assert.throws(() => parsePage({ items: [row], next: null }, id));
});
test('Enforce a bounded page and an exclusive cursor', () => {
  const items = Array.from({ length: 20 }, (_, i) => ({ ...row, id: (30 - i).toString(16).padStart(24, '0') }));
  const next = items.at(-1).id;
  assert.deepEqual(parsePage({ items, next }), { items, next });
  assert.throws(() => parsePage({ items, next: id }));
  assert.throws(() => parsePage({ items: [...items, row], next: null }));
});
test('Report with server revision and an allowed reason only', () => {
  assert.deepEqual(reportPayload(row, 'privacy'), { reason: 'privacy', revision: 1 });
  assert.throws(() => reportPayload({ ...row, revision: 0 }, 'abuse'));
  for (const reason of ['constructor','__proto__','text',null]) assert.throws(() => reportPayload(row, reason));
});
test('Require a private pending submission receipt', () => {
  assert.equal(validReceipt({ id, status: 'pending', replayed: false }), true);
  assert.equal(validReceipt({ id, status: 'pending', replayed: true }), true);
  assert.equal(validReceipt({ id, status: 'published', replayed: false }), false);
  assert.equal(validReceipt({ id, status: 'pending' }), false);
});
test('Omit raw errors, credentials and network detail from feedback', () => {
  for (const status of [400,401,403,404,409,429,500,undefined]) {
    assert.doesNotMatch(safeError({ status, message: 'internal-secret' }), /internal-secret/);
  }
});
