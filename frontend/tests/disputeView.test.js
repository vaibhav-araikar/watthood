import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDirectory, parseDetail, cleanText, availableTopics, validateFile, photo,
  checkReceipt, safeMessage, sizeLimit } from '../src/pages/disputes/disputeView.js';

const id = 'a'.repeat(24), bookingId = 'b'.repeat(24), date = '2026-12-01T05:40:00.000Z';
const booking = { id: bookingId, station: 'Cedar Court', endedAt: date };
const row = { id, bookingId, category: 'meter', status: 'investigating', sent: 1 };
const profile = { role: 'host', bookings: [booking], cases: [row] };
const active = { id, status: 'investigating', revision: 3, outcome: null };
const quota = { revision: 3, remaining: 4 };
const closed = { ...active, status: 'resolved', outcome: 'inconclusive' };
const receipt = { id, createdAt: date, replayed: false };
test('Project only the participant directory fields', () => {
  assert.deepEqual(parseDirectory({ ...profile, token: 'private', bookings: [{ ...booking, userId: id }],
    cases: [{ ...row, description: 'private', actorId: id }] }), profile);
});
test('Suppress topic and private fields for an invitation', () => {
  const data = parseDirectory({ ...profile, cases: [{ ...row, status: 'invited', finding: 'private' }] });
  assert.deepEqual(data.cases[0], { id, bookingId, status: 'invited', sent: 1 });
});
test('Reject unknown identities, topics and states', () => {
  assert.throws(() => parseDirectory({ ...profile, role: 'support_admin' }));
  for (const changes of [{ category: 'constructor' }, { status: 'deleted' }, { sent: 6 }, { id: '../' }]) {
    assert.throws(() => parseDirectory({ ...profile, cases: [{ ...row, ...changes }] }));
  }
});
test('Reject duplicate cases, duplicate sessions and unlinked bookings', () => {
  assert.throws(() => parseDirectory({ ...profile, cases: [row,row] }));
  assert.throws(() => parseDirectory({ ...profile, bookings: [booking,booking] }));
  assert.throws(() => parseDirectory({ ...profile, cases: [{ ...row, bookingId: id }] }));
});
test('Reject invalid session time and accept an empty case list', () => {
  assert.throws(() => parseDirectory({ ...profile, bookings: [{ ...booking, endedAt: 'invalid' }] }));
  assert.deepEqual(parseDirectory({ ...profile, role: 'driver', cases: [] }).cases, []);
});
test('Read reporter state only for the selected case and revision', () => {
  assert.equal(parseDetail(row, quota, active).status, 'investigating');
  for (const changes of [{ revision: 4 }, { id: bookingId }, { outcome: 'upheld' }, { status: 'invited' }]) {
    assert.throws(() => parseDetail(row, quota, { ...active, ...changes }));
  }
});
test('Invitations cannot inherit reporter status or outcome', () => {
  const invitation = { ...row, status: 'invited' };
  assert.throws(() => parseDetail(invitation, quota, active));
  assert.deepEqual(parseDetail(invitation, quota, null), { ...quota, status: 'invited', outcome: null });
});
test('Reject unsafe quotas and revisions', () => {
  for (const change of [{ remaining: 6 }, { remaining: -1 }, { remaining: 0.1 }, { revision: '3' }]) {
    assert.throws(() => parseDetail(row, { ...quota, ...change }, active));
  }
});
test('Resolved cases require a permitted outcome and no remaining responses', () => {
  assert.throws(() => parseDetail(row, quota, closed));
  assert.throws(() => parseDetail(row, { ...quota, remaining: 0 }, { ...closed, outcome: 'refunded' }));
  assert.equal(parseDetail(row, { ...quota, remaining: 0 }, closed).outcome, 'inconclusive');
});
test('Suppress duplicate disputes and preserve separate reports', () => {
  const list = availableTopics([row, { ...row, category: 'safety' }], bookingId);
  assert.ok(!list.includes('meter') && list.includes('safety'));
  assert.ok(availableTopics([row], id).includes('meter'));
});
test('Normalize response text and count Unicode code points', () => {
  assert.equal(cleanText(' e\u0301\r\nA ', 1000), 'é\nA');
  assert.equal(cleanText('🚙'.repeat(1000), 1000).length, 2000);
  assert.throws(() => cleanText('🚙'.repeat(1001), 1000));
  assert.equal(cleanText('A'.repeat(2000), 2000).length, 2000);
});
test('Reject empty, hidden, directional and control-only submissions', () => {
  for (const text of ['  ', '\u200B', 'abc\u202E', 'a\u0000', '\uD800', null]) assert.throws(() => cleanText(text, 1000));
});
test('Check photo type and size before opening a file', () => {
  validateFile('image/jpeg', sizeLimit);
  assert.throws(() => validateFile('image/png', sizeLimit + 1));
  assert.throws(() => validateFile('image/svg+xml', 32));
  assert.throws(() => validateFile('image/png', 0));
});
test('Do not send filenames or mismatched image signatures', () => {
  const sample = { contentType: 'image/png', base64: 'iVBORw0KGgoAAAAA' };
  assert.deepEqual(photo({ ...sample, filename: 'private' }), sample);
  assert.throws(() => photo({ ...sample, contentType: 'image/jpeg' }));
  assert.throws(() => photo({ ...sample, base64: sample.base64 + ' ' }));
});
test('Validate initial and replayed receipts against the operation', () => {
  assert.equal(checkReceipt({ ...receipt, status: 'opened', category: 'billing' }, 'billing'), id);
  assert.equal(checkReceipt({ ...receipt, replayed: true, hasImage: true }, null, true), id);
  assert.throws(() => checkReceipt({ ...receipt, hasImage: false }, null, true));
  assert.throws(() => checkReceipt({ ...receipt, status: 'opened', category: 'meter' }, 'billing'));
});
test('Do not expose private server errors', () => {
  for (const status of [400,401,403,404,409,413,415,429,503]) {
    assert.doesNotMatch(safeMessage({ status, message: 'Private server error' }), /Private server/);
  }
});
