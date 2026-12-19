import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { sessionReviewFixture } from '../scripts/sessionReviewFixture.mjs';
import { buildSessionReview, normalizeReview } from '../src/utils/sessionReview.js';
import { submitTestSessionReview } from '../src/services/sessionReview.service.js';
import Review from '../src/models/sessionReview.model.js';

const oid = () => new mongoose.Types.ObjectId();
const code = status => error => error.status === status;
const input = { rating: 5, comment: '  Reliable charging.  ' };
const build = (f, actor = f.session.driverId) => buildSessionReview(actor, f, input, new Date());
const record = () => build(sessionReviewFixture());

test('Accept integer stars at both boundaries and an omitted comment', () => {
  for (const rating of [1,5]) assert.deepEqual(normalizeReview({ rating }), { rating, comment: '' });
});
test('Normalize whitespace, Unicode and line endings', () => {
  assert.equal(normalizeReview({ rating: 4, comment: '  cafe\u0301\r\nGreat!  ' }).comment, 'café\nGreat!');
});
test('Reject missing, coerced, fractional and out-of-range scores', () => {
  for (const rating of [null, undefined, true, 0, 6, -1, 4.5, NaN, Infinity, '4', [5]]) {
    assert.throws(() => normalizeReview({ rating }), code(400));
  }
});
test('Reject unknown fields and participant or moderation overrides', () => {
  for (const field of ['hostId','direction','authorId','recipientId','status','sessionId','createdAt','__proto__']) {
    assert.throws(() => normalizeReview({ ...input, [field]: 'forged' }), code(400));
  }
});
test('Reject malformed bodies and inherited fields', () => {
  for (const body of [null, [], '', {}, Object.create(input)]) assert.throws(() => normalizeReview(body), code(400));
});
test('Bound review text and reject invalid Unicode and control characters', () => {
  const emoji = '⚡'.repeat(500);
  assert.equal(normalizeReview({ rating: 3, comment: emoji }).comment, emoji);
  assert.equal(normalizeReview({ rating: 3, comment: '🚗'.repeat(500) }).comment.length, 1000);
  for (const comment of [emoji + '!', 1, null, {}, [], '\u0000', '\u202e', '\ud800']) {
    assert.throws(() => normalizeReview({ rating: 3, comment }), code(400));
  }
});
test('Driver reviews the host account and keeps the host profile separate', () => {
  const f = sessionReviewFixture();
  const row = build(f, String(f.session.driverId));
  assert.equal(row.direction, 'driver_to_host');
  assert.equal(row.recipientId, f.host.userId);
  assert.equal(row.hostId, f.host._id);
  assert.equal(row.comment, 'Reliable charging.');
});
test('Host reviews the charging driver', () => {
  const f = sessionReviewFixture();
  const row = build(f, f.host.userId);
  assert.equal(row.direction, 'host_to_driver');
  assert.equal(row.recipientId, f.session.driverId);
});
test('Hide unavailable session from outsiders and reject host profile as login', () => {
  const f = sessionReviewFixture();
  for (const actor of [oid(), f.host._id, f.charger._id, null]) assert.throws(() => build(f, actor), code(404));
});
test('Reject self review and mismatched host identity', () => {
  const f = sessionReviewFixture();
  f.host.userId = f.session.driverId;
  assert.throws(() => build(f), code(404));
  assert.throws(() => build({ ...sessionReviewFixture(), host: f.host }), code(404));
});
test('Require completion of both booking and session', () => {
  for (const name of ['session','booking']) for (const status of ['in_progress','cancelled','disputed','expired',null]) {
    const f = sessionReviewFixture();
    f[name].status = status;
    assert.throws(() => build(f), code(409));
  }
});
test('Reject cross-booking, vehicle, charger, driver or host links', () => {
  for (const key of ['_id','vehicleId','hostId','chargerId','driverId']) {
    const f = sessionReviewFixture();
    f.booking[key] = oid();
    assert.throws(() => build(f), code(409));
  }
  const f = sessionReviewFixture();
  f.charger.hostId = oid();
  assert.throws(() => build(f), code(409));
});
test('Require distinct verified readings bound to the participants and session', () => {
  for (const name of ['initial','final']) {
    for (const key of ['_id','sessionId','chargerId','submittedBy','verifiedBy','verificationStatus','readingType','source','evidenceId']) {
      const f = sessionReviewFixture();
      f[name][key] = null;
      assert.throws(() => build(f), code(409));
    }
  }
  const f = sessionReviewFixture();
  f.final.evidenceId = f.initial.evidenceId;
  assert.throws(() => build(f), code(409));
});
test('Reject invalid meter chronology and future completion', () => {
  for (const alter of [f => { f.session.endedAt = new Date(Date.now() + 60000); },
    f => { f.initial.verifiedAt = f.session.endedAt; }, f => { f.final.recordedAt = f.session.startedAt; },
    f => { f.session.checkedInAt = new Date(NaN); }]) {
    const f = sessionReviewFixture();
    alter(f);
    assert.throws(() => build(f), code(409));
  }
});
test('Reject inconsistent energy, price and electricity subtotal', () => {
  for (const key of ['energyConsumedWh','electricityCostPaise','pricePerKWhPaise']) {
    const f = sessionReviewFixture();
    f.session[key]++;
    assert.throws(() => build(f), code(409));
  }
});
test('Allow a verified zero-energy session without requiring any payment', () => {
  const f = sessionReviewFixture();
  f.final.readingWh = f.initial.readingWh;
  f.session.energyConsumedWh = f.session.electricityCostPaise = 0;
  assert.equal(build(f).rating, 5);
});
test('Default to private pending status and serialize a minimal receipt', async () => {
  const row = new Review(record());
  await row.validate();
  assert.deepEqual(row.toJSON(), { id: String(row._id), status: 'pending' });
  assert.equal(Review.schema.path('comment').options.select, false);
});
test('Reject publication, self review and invalid scores at model level', async () => {
  const base = record();
  for (const change of [{ status: 'published' }, { rating: '5' }, { rating: 4.2 },
    { direction: 'host_to_driver' }, { recipientId: base.authorId }, { comment: null }]) {
    await assert.rejects(new Review({ ...base, ...change }).validate());
  }
  assert.throws(() => new Review({ ...base, paymentId: oid() }));
});
test('Protect both directions with independent unique session and booking indexes', () => {
  const indexes = Review.schema.indexes().filter(([, options]) => options.unique);
  assert.deepEqual(indexes.map(([keys]) => keys), [{ sessionId: 1, direction: 1 }, { bookingId: 1, direction: 1 }]);
});
test('Reject changes and removal through model operations', async () => {
  await assert.rejects(Review.updateOne({}, { $set: { rating: 2 } }).exec(), /append-only/);
  await assert.rejects(Review.deleteMany({}).exec(), /append-only/);
  await assert.rejects(Review.bulkWrite([]), /append-only/);
});
test('Submission fails closed without the dedicated test database', async () => {
  await assert.rejects(submitTestSessionReview({}, oid(), input), code(503));
});
