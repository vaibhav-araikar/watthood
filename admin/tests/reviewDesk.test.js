import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQueue, filterRows, readComment, decision, checkReceipt, safeError } from '../src/reviews/reviewDesk.js';

const createdAt = '2026-12-19T02:00:00.000Z';
const pending = { id: 'a'.repeat(24), direction: 'driver_to_host', rating: 5,
  state: 'pending', revision: 0, history: [], createdAt };
const published = { ...pending, id: 'b'.repeat(24), revision: 1, state: 'published', history: [
  { action: 'publish', reason: 'meets_guidelines', revision: 1, state: 'published', createdAt }
] };
const reported = { ...published, id: 'c'.repeat(24), direction: 'host_to_driver', revision: 2,
  state: 'reported', history: [
    { action: 'report', reason: 'abuse', revision: 2, state: 'reported', createdAt }, ...published.history
  ] };
const inspection = { ...reported, comment: 'Example', reportReason: 'abuse' };
const parse = (...items) => parseQueue({ items });

test('Show reported reviews first and exclude private fields', () => {
  const input = { ...reported, comment: 'secret', userId: 'private',
    history: reported.history.map(event => ({ ...event, actorId: 'private' })) };
  assert.deepEqual(parse(published, pending, input), [reported, pending, published]);
});
test('Reject duplicate and invalid identifiers and oversized queues', () => {
  assert.throws(() => parse(pending, pending));
  assert.throws(() => parse({ ...pending, id: '../review' }));
  assert.throws(() => parse(...Array.from({ length: 51 }, (_, i) => ({ ...pending, id: String(i).padStart(24, '0') }))));
});
test('Reject invalid direction, score, timestamp or revision', () => {
  for (const item of [{ direction: 'constructor' }, { rating: 1.5 }, { rating: 6 }, { createdAt: 'today' },
    { revision: -1 }, { revision: 1 }, { state: 'published' }]) assert.throws(() => parse({ ...pending, ...item }));
});
test('Require valid history transitions and matching latest status', () => {
  assert.throws(() => parse({ ...reported, state: 'published' }));
  assert.throws(() => parse({ ...reported, history: [...reported.history].reverse() }));
  assert.throws(() => parse({ ...published, history: [{ ...published.history[0], action: 'restore', reason: 'decision_reversed' }] }));
});
test('Intersect state and participant filters without changing the queue', () => {
  const rows = parse(published, pending, reported);
  assert.deepEqual(filterRows(rows, 'all', 'host_to_driver'), [reported]);
  assert.deepEqual(filterRows(rows, 'pending', 'host_to_driver'), []);
  assert.deepEqual(filterRows(rows, 'hidden'), []);
  assert.deepEqual(filterRows([{ state: 'rejected' }, { state: 'removed' }, ...rows], 'hidden').length, 2);
  assert.equal(rows.length, 3);
});
test('Read plain text and allow reviews with no comment', () => {
  assert.equal(readComment(inspection, reported), 'Example');
  assert.equal(readComment({ ...pending, comment: '', reportReason: null }, pending), '');
  assert.throws(() => readComment({ ...inspection, comment: 'a'.repeat(501) }, reported));
});
test('Reject inspection for another review, score, direction, state, revision or reason', () => {
  for (const props of [{ id: pending.id }, { rating: 1 }, { direction: pending.direction }, { state: 'removed' },
    { revision: 1 }, { reportReason: 'spam' }]) assert.throws(() => readComment({ ...inspection, ...props }, reported));
});
test('Only revision, action and reason go into a decision', () => {
  assert.deepEqual(decision(inspection, 'dismiss', 'no_violation'), { action: 'dismiss', reason: 'no_violation', revision: 2 });
  assert.equal(decision(pending, 'publish', 'meets_guidelines').revision, 0);
});
test('Reject invalid decision reasons and recipient actions', () => {
  assert.throws(() => decision(reported, 'remove', ''));
  assert.throws(() => decision(published, 'report', 'spam'));
  assert.throws(() => decision(pending, 'reject', 'no_violation'));
  assert.throws(() => decision(pending, 'constructor', 'spam'));
});
test('Enforce publish, rejection, removal and restoration rules', () => {
  assert.equal(decision(published, 'remove', 'spam').revision, 1);
  assert.equal(decision(pending, 'reject', 'privacy').reason, 'privacy');
  assert.throws(() => decision(reported, 'publish', 'meets_guidelines'));
  for (const state of ['removed', 'rejected']) {
    assert.equal(decision({ state, revision: 3 }, 'restore', 'decision_reversed').action, 'restore');
  }
});
test('Require exact next revision, review and destination in decision receipts', () => {
  const result = { id: reported.id, state: 'published', revision: 3 };
  assert.equal(checkReceipt(result, reported, 'dismiss'), 'Published');
  for (const props of [{ id: published.id }, { state: 'removed' }, { revision: 2 }, { revision: 4 }]) {
    assert.throws(() => checkReceipt({ ...result, ...props }, reported, 'dismiss'));
  }
});
test('Provide recovery guidance without exposing raw errors', () => {
  assert.match(safeError({ status: 409 }), /inspect again/);
  assert.match(safeError({ status: 429 }), /minute/);
  assert.doesNotMatch(safeError(new Error('private-token')), /private-token/);
});
