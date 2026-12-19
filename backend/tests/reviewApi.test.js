import test from 'node:test';
import assert from 'node:assert/strict';
import { localReviewRequest, reviewApiEnabled, parseRatingQuery, reviewPathId, safeReviewError } from '../src/utils/reviewApi.js';

const env = { NODE_ENV: 'test', REVIEWS_API_TEST_ENABLED: 'true' };
const database = 'wh_test_reviews_' + 'a'.repeat(20);
const socket = { localAddress: '127.0.0.1', remoteAddress: '127.0.0.1', localPort: 3001 };
const headers = { host: '127.0.0.1:3001', origin: 'http://127.0.0.1:3001', 'x-watthood-review': '1' };
const invalid = e => e.status === 400;
test('Review HTTP requires test mode and explicit activation', () => {
  assert.equal(reviewApiEnabled(env, database), true);
  for (const NODE_ENV of ['development', 'production', undefined]) assert.equal(reviewApiEnabled({ ...env, NODE_ENV }, database), false);
  for (const flag of [true, '1', 'false', undefined]) assert.equal(reviewApiEnabled({ ...env, REVIEWS_API_TEST_ENABLED: flag }, database), false);
});
test('Review HTTP requires a dedicated generated database', () => {
  for (const db of [undefined, 'watthood_dev', 'test', database + '1', database.slice(1)]) assert.equal(reviewApiEnabled(env, db), false);
});
test('Accept local same-origin requests with the explicit review header', () => {
  assert.equal(localReviewRequest(socket, headers, 'POST'), true);
  assert.equal(localReviewRequest(socket, { ...headers, origin: undefined }, 'GET'), true);
  assert.equal(localReviewRequest(socket, { ...headers, origin: undefined }, 'POST'), false);
});
test('Reject nonlocal sockets and untrusted hosts or origins', () => {
  for (const field of ['localAddress','remoteAddress']) assert.equal(localReviewRequest({ ...socket, [field]: '192.0.2.1' }, headers, 'GET'), false);
  for (const change of [{ host: 'localhost:3001' }, { origin: 'null' }, { origin: 'http://127.0.0.1:3002' },
    { 'sec-fetch-site': 'cross-site' }, { 'x-watthood-review': undefined }]) {
    assert.equal(localReviewRequest(socket, { ...headers, ...change }, 'POST'), false);
  }
});
test('Normalize a literal review ObjectId and reject arrays or filters', () => {
  assert.equal(reviewPathId('A'.repeat(24)), 'a'.repeat(24));
  for (const value of [[], {}, 'x', 'a'.repeat(25), 'a'.repeat(23), null]) assert.throws(() => reviewPathId(value), invalid);
});
test('Allow both rating directions and an exclusive listing cursor', () => {
  for (const direction of ['driver_to_host','host_to_driver']) {
    assert.deepEqual(parseRatingQuery({ direction }), { direction, before: null });
    const before = 'f'.repeat(24);
    assert.deepEqual(parseRatingQuery({ direction, before }, true), { direction, before });
  }
});
test('Reject identity overrides, repeated query keys and invalid pagination', () => {
  const direction = 'driver_to_host';
  for (const query of [{}, { direction: [direction] }, { direction, recipientId: 'me' }, { direction, before: '' },
    { direction: 'both' }, { direction, before: ['a'.repeat(24)] }]) assert.throws(() => parseRatingQuery(query, true), invalid);
  assert.throws(() => parseRatingQuery({ direction, before: 'e'.repeat(24) }), invalid);
});
test('Return safe HTTP errors without provider or database details', () => {
  for (const status of [400,401,403,404,409,413,415,429,500,503,11000,undefined]) {
    const result = safeReviewError({ status, message: 'private details', body: 'token' });
    assert.equal(result.status, [11000,undefined].includes(status) ? 500 : status);
    assert.equal(result.body.success, false);
    assert.doesNotMatch(JSON.stringify(result), /private details|token/);
  }
});
