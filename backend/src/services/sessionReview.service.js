import mongoose from 'mongoose';
import Review from '../models/sessionReview.model.js';
import { buildSessionReview, normalizeReview, reviewError, reviewParticipants, validReviewId } from '../utils/sessionReview.js';

const oid = value => new mongoose.Types.ObjectId(String(value));
const same = (a, b) => String(a) === String(b);
const projection = fields => Object.fromEntries(fields.split(' ').map(field => [field, 1]));

// Test harness only. No route imports this service. Auth must come from the server.
export async function submitTestSessionReview(auth, sessionId, body) {
  const connection = mongoose.connection;
  const db = connection.db;
  if (process.env.NODE_ENV !== 'test' || connection.readyState !== 1 ||
      !/^wh_test_reviews_[a-f0-9]{20}$/.test(db?.databaseName)) throw reviewError(503);
  if (auth?.scope !== 'account' || !validReviewId(auth.userId) || !validReviewId(auth.sessionId)) throw reviewError(401);
  if (!validReviewId(sessionId)) throw reviewError(400);
  const input = normalizeReview(body);
  const userId = oid(auth.userId);
  const loginId = oid(auth.sessionId);
  const chargingId = oid(sessionId);
  for (let retry = 0; ; retry++) {
    try {
      return await connection.transaction(async tx => {
        if (process.env.NODE_ENV !== 'test' || connection.db !== db) throw reviewError(503);
        const now = new Date();
        const lookup = (collection, key, fields) => {
          if (!validReviewId(key)) throw reviewError(409);
          return db.collection(collection).findOne({ _id: oid(key) }, { projection: projection(fields), session: tx });
        };
        // Serialize acceptance with logout and account suspension. Rejections roll back these writes.
        for (const [collection, filter] of [
          ['authSessions', { _id: loginId, userId, revokedAt: null, expiresAt: { $gt: now } }],
          ['users', { _id: userId, accountStatus: 'active', emailVerifiedAt: { $type: 'date' } }]
        ]) {
          const result = await db.collection(collection).updateOne(filter, { $inc: { __v: 1 } }, { session: tx });
          if (result.modifiedCount !== 1) throw reviewError(401);
        }
        const session = await lookup('chargingSessions', chargingId,
          'bookingId driverId hostId vehicleId chargerId status checkedInAt startedAt endedAt initialReadingId finalReadingId energyConsumedWh electricityCostPaise pricePerKWhPaise');
        if (!session || !validReviewId(session.hostId)) throw reviewError(404);
        const host = await lookup('hosts', session.hostId, 'userId');
        const parties = reviewParticipants(userId, session, host);
        if (parties.direction === 'host_to_driver') {
          const owner = await db.collection('users').findOne({ _id: userId, role: 'verified_host' },
            { projection: { _id: 1 }, session: tx });
          if (!owner) throw reviewError(404);
          const active = await db.collection('hosts').updateOne({ _id: host._id, userId, status: 'approved' },
            { $inc: { __v: 1 } }, { session: tx });
          if (active.modifiedCount !== 1) throw reviewError(404);
        }
        if (session.status !== 'completed') throw reviewError(409);
        const booking = await lookup('bookings', session.bookingId, 'status driverId hostId vehicleId chargerId pricePerKWhPaise');
        const charger = await lookup('chargers', session.chargerId, 'hostId');
        const meterFields = 'sessionId chargerId readingType source readingWh evidenceId submittedBy verifiedBy verificationStatus recordedAt verifiedAt';
        const initial = await lookup('meterReadings', session.initialReadingId, meterFields);
        const final = await lookup('meterReadings', session.finalReadingId, meterFields);
        const record = buildSessionReview(userId, { session, booking, charger, host, initial, final }, input, now);
        const existing = await Review.findOne({ sessionId: chargingId, direction: record.direction })
          .select('+comment').session(tx).lean();
        if (existing) {
          if (existing.status !== 'pending' || existing.rating !== record.rating || existing.comment !== record.comment ||
              ['authorId','recipientId','driverId','hostId','chargerId','bookingId'].some(key => !same(existing[key], record[key]))) {
            throw reviewError(409);
          }
          return { id: String(existing._id), status: 'pending', replayed: true };
        }
        const [created] = await Review.create([record], { session: tx });
        return { id: String(created._id), status: 'pending', replayed: false };
      }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
    } catch (error) {
      if (error.code !== 11000) throw error;
      if (retry > 0) throw reviewError(409);
      // Re-read once in a fresh transaction after a unique index race.
    }
  }
}
