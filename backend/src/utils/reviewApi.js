import { REVIEW_DIRECTIONS } from './sessionReview.js';

export const REVIEW_BODY_BYTES = 4096;
export const REVIEW_WRITE_LIMIT = 20;
export const REVIEW_READ_LIMIT = 60;

export function reviewApiEnabled(env, database) {
  return env?.NODE_ENV === 'test' && env.REVIEWS_API_TEST_ENABLED === 'true' &&
    typeof database === 'string' && /^wh_test_reviews_[a-f0-9]{20}$/.test(database);
}

export function localReviewRequest(socket, headers, method) {
  if (socket.localAddress !== '127.0.0.1' || socket.remoteAddress !== '127.0.0.1' ||
      !Number.isInteger(socket.localPort) || socket.localPort < 1 || socket.localPort > 65535) return false;
  const host = '127.0.0.1:' + socket.localPort;
  if (headers.host !== host || headers['x-watthood-review'] !== '1' ||
      (headers['sec-fetch-site'] && headers['sec-fetch-site'] !== 'same-origin')) return false;
  // Same-origin browser reads can omit Origin. Every write must carry it.
  return headers.origin === 'http://' + host || (method === 'GET' && headers.origin === undefined);
}

export function reviewPathId(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value)) throw requestError(400);
  return value.toLowerCase();
}

export function parseRatingQuery(query, page = false) {
  const allowed = page ? ['direction', 'before'] : ['direction'];
  if (!query || !Object.hasOwn(query, 'direction') || !REVIEW_DIRECTIONS.includes(query.direction) ||
      Object.keys(query).some(key => !allowed.includes(key))) throw requestError(400);
  const before = Object.hasOwn(query, 'before') ? reviewPathId(query.before) : null;
  return { direction: query.direction, before };
}

export function requestError(status) {
  return Object.assign(new Error('Review request rejected'), { status });
}

const messages = new Map([
  [400, 'Invalid review request.'], [401, 'Authentication required.'], [403, 'Request denied.'],
  [404, 'Review resource unavailable.'], [409, 'Review changed or action unavailable.'],
  [413, 'Review request too large.'], [415, 'JSON required.'], [429, 'Too many requests.'],
  [500, 'Review request failed.'], [503, 'Reviews unavailable.']
]);
export function safeReviewError(error) {
  const status = messages.has(error?.status) ? error.status : 500;
  return { status, body: { success: false, message: messages.get(status) } };
}
