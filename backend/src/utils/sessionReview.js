export const REVIEW_DIRECTIONS = Object.freeze(['driver_to_host', 'host_to_driver']);
export const MAX_REVIEW_CHARACTERS = 500;

export function reviewError(status) {
  const messages = {
    400: 'Invalid review request', 401: 'Account session required',
    404: 'Session unavailable', 409: 'Review unavailable or already submitted',
    503: 'Reviews unavailable'
  };
  return Object.assign(new Error(messages[status]), { status });
}

export function normalizeReview(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(body)) ||
      !Object.hasOwn(body, 'rating') || Object.keys(body).some(k => !['rating', 'comment'].includes(k)) ||
      !Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) throw reviewError(400);
  const text = Object.hasOwn(body, 'comment') ? body.comment : '';
  if (typeof text !== 'string' || text.length > MAX_REVIEW_CHARACTERS * 2 ||
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uD800-\uDFFF\u202A-\u202E\u2066-\u2069]/u.test(text)) {
    throw reviewError(400);
  }
  const comment = text.replace(/\r\n?/g, '\n').trim().normalize('NFC');
  if (Array.from(comment).length > MAX_REVIEW_CHARACTERS) throw reviewError(400);
  return { rating: body.rating, comment };
}

const id = value => typeof value === 'string' ? value :
  value?._bsontype === 'ObjectId' ? value.toHexString() : '';
export const validReviewId = value => /^[0-9a-f]{24}$/i.test(id(value));
const same = (a, b) => validReviewId(a) && id(a).toLowerCase() === id(b).toLowerCase();
const date = value => value instanceof Date && Number.isFinite(+value);
const amount = value => Number.isSafeInteger(value) && value >= 0;

// Accept only server-loaded relationships. The author never supplies the recipient.
export function reviewParticipants(actor, session, host) {
  if (!session || !host || !same(host._id, session.hostId) ||
      !validReviewId(host.userId) || !validReviewId(session.driverId) ||
      same(host.userId, session.driverId)) throw reviewError(404);
  if (same(actor, session.driverId)) return {
    direction: 'driver_to_host', authorId: session.driverId, recipientId: host.userId
  };
  if (same(actor, host.userId)) return {
    direction: 'host_to_driver', authorId: host.userId, recipientId: session.driverId
  };
  throw reviewError(404);
}

export function buildSessionReview(actor, { session: s, booking, host, charger, initial, final }, body, now) {
  const parties = reviewParticipants(actor, s, host);
  const fail = () => { throw reviewError(409); };
  if (!validReviewId(s._id) || s.status !== 'completed' || booking?.status !== 'completed' ||
      !same(s.bookingId, booking._id) || !same(s.chargerId, charger?._id) || !same(s.hostId, charger?.hostId) ||
      ['driverId','hostId','vehicleId','chargerId'].some(key => !same(s[key], booking[key])) ||
      s.pricePerKWhPaise !== booking.pricePerKWhPaise || !Number.isSafeInteger(s.pricePerKWhPaise) ||
      s.pricePerKWhPaise < 1 || s.pricePerKWhPaise > 10000 ||
      ![s.checkedInAt, s.startedAt, s.endedAt, now].every(date) ||
      s.checkedInAt > s.startedAt || s.startedAt > s.endedAt || s.endedAt > now ||
      !amount(s.energyConsumedWh) || !amount(s.electricityCostPaise)) fail();
  for (const [reading, type, readingId] of [[initial, 'initial', s.initialReadingId], [final, 'final', s.finalReadingId]]) {
    if (!reading || !same(reading._id, readingId) || reading.readingType !== type ||
        reading.verificationStatus !== 'verified' || reading.source !== 'manual' ||
        !same(reading.sessionId, s._id) || !same(reading.chargerId, s.chargerId) ||
        !same(reading.submittedBy, host.userId) || !same(reading.verifiedBy, s.driverId) ||
        !validReviewId(reading.evidenceId) || !amount(reading.readingWh) ||
        !date(reading.recordedAt) || !date(reading.verifiedAt) ||
        reading.recordedAt > reading.verifiedAt || reading.verifiedAt > now) fail();
  }
  if (same(initial._id, final._id) || same(initial.evidenceId, final.evidenceId) ||
      initial.recordedAt < s.checkedInAt || initial.verifiedAt > s.startedAt || final.recordedAt < s.endedAt ||
      final.readingWh - initial.readingWh !== s.energyConsumedWh ||
      (BigInt(s.energyConsumedWh) * BigInt(s.pricePerKWhPaise) + 500n) / 1000n !== BigInt(s.electricityCostPaise)) fail();
  return {
    sessionId: s._id, bookingId: s.bookingId, hostId: s.hostId, driverId: s.driverId,
    chargerId: s.chargerId, ...parties, ...normalizeReview(body)
  };
}
