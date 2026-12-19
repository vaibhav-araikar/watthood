import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { parseReviewAction, nextReviewState, summarizeRatings } from '../src/utils/reviewModeration.js';
import { ReviewEvent, ReviewInspection } from '../src/models/reviewModeration.model.js';
import { getTestRating, listTestReceivedReviews, inspectTestReview, decideTestReview, reportTestReview } from '../src/services/reviewModeration.service.js';

const status = n => e => e.status === n;
const oid = () => new mongoose.Types.ObjectId();
const publish = { action: 'publish', reason: 'meets_guidelines', revision: 0 };
const event = () => ({ actorType: 'admin', reviewId: oid(), loginId: oid(), actorId: oid(),
  ...publish, revision: 1, previous: 'pending', state: 'published' });

test('Allow publication or rejection of a new review', () => {
  assert.deepEqual(parseReviewAction(publish), publish);
  assert.equal(nextReviewState('pending', 'publish', 'meets_guidelines'), 'published');
  assert.equal(nextReviewState('pending', 'reject', 'privacy'), 'rejected');
});
test('Report a published rating using a bounded reason', () => {
  assert.deepEqual(parseReviewAction({ revision: 1, reason: 'abuse' }, true),
    { revision: 1, action: 'report', reason: 'abuse' });
  assert.equal(nextReviewState('published', 'report', 'abuse'), 'reported');
});
test('Dismiss a report or remove the rating', () => {
  assert.equal(nextReviewState('reported', 'dismiss', 'no_violation'), 'published');
  assert.equal(nextReviewState('reported', 'remove', 'spam'), 'removed');
  assert.equal(nextReviewState('published', 'remove', 'privacy'), 'removed');
});
test('Require a reversal to restore a removed or rejected rating', () => {
  for (const state of ['removed','rejected']) {
    assert.equal(nextReviewState(state, 'restore', 'decision_reversed'), 'published');
    assert.throws(() => nextReviewState(state, 'publish', 'meets_guidelines'), status(409));
  }
});
test('Deny invalid transitions and duplicate publication', () => {
  for (const state of ['published','reported','unknown']) {
    assert.throws(() => nextReviewState(state, 'publish', 'meets_guidelines'), status(409));
  }
  assert.throws(() => nextReviewState('pending', 'report', 'privacy'), status(409));
});
test('Reject malformed revision and client-supplied identities', () => {
  for (const revision of [-1, 0.5, '1', null, NaN, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => parseReviewAction({ ...publish, revision }), status(400));
  }
  for (const key of ['status','actorId','recipientId','rating','reviewId','comment']) {
    assert.throws(() => parseReviewAction({ ...publish, [key]: 1 }), status(400));
  }
});
test('Reject forged actions, unsafe keys and unsanctioned reasons', () => {
  for (const action of ['__proto__','toString','constructor', 'report', ['publish']]) {
    assert.throws(() => parseReviewAction({ ...publish, action }), status(400));
  }
  for (const body of [null, [], Object.create(publish), { ...publish, reason: 'personal details' }]) {
    assert.throws(() => parseReviewAction(body), status(400));
  }
  assert.throws(() => parseReviewAction(publish, true), status(400));
});
test('Distinguish unrated from a minimum score', () => {
  assert.deepEqual(summarizeRatings(0, 0), { count: 0, average: null });
  assert.deepEqual(summarizeRatings(3, 3), { count: 3, average: 1 });
});
test('Round one decimal half up without floating point ties', () => {
  assert.equal(summarizeRatings(4, 17).average, 4.3);
  assert.equal(summarizeRatings(3, 13).average, 4.3);
  assert.equal(summarizeRatings(3, 14).average, 4.7);
});
test('Reject invalid or unsafe rating totals', () => {
  for (const pair of [[1,0],[0,1],[-1,0],[2,11],[1,2.5],[1,Number.MAX_SAFE_INTEGER + 1]]) {
    assert.throws(() => summarizeRatings(...pair), status(409));
  }
});
test('Hide moderation and inspection records from JSON responses', async () => {
  const row = new ReviewEvent(event());
  await row.validate();
  assert.deepEqual(row.toJSON(), {});
  const view = new ReviewInspection({ reviewId: oid(), actorId: oid(), loginId: oid(), revision: 0 });
  await view.validate();
  assert.deepEqual(view.toJSON(), {});
});
test('Reject mismatched event type, revision and destination', async () => {
  for (const fields of [{ actorType: 'recipient' }, { revision: 2 }, { state: 'removed' }, { revision: '1' }]) {
    await assert.rejects(new ReviewEvent({ ...event(), ...fields }).validate());
  }
});
test('Protect event revisions and recipient report uniqueness', () => {
  const unique = ReviewEvent.schema.indexes().filter(([, options]) => options.unique);
  assert.deepEqual(unique.map(([key]) => key), [{ reviewId: 1, revision: -1 }, { reviewId: 1, actorId: 1 }]);
  assert.deepEqual(unique[1][1].partialFilterExpression, { action: 'report' });
});
test('Block common event and inspection edits and deletions', async () => {
  for (const model of [ReviewEvent, ReviewInspection]) {
    await assert.rejects(model.updateOne({}, { $set: { revision: 4 } }).exec(), /append-only/);
    await assert.rejects(model.deleteMany({}).exec(), /append-only/);
    await assert.rejects(model.bulkWrite([]), /append-only/);
  }
});
test('Reject every service operation without an isolated connection', async () => {
  for (const fn of [getTestRating, listTestReceivedReviews, inspectTestReview, decideTestReview, reportTestReview]) {
    await assert.rejects(fn({}, 'driver_to_host'), status(503));
  }
});
