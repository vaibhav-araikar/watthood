import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { generateAccessToken } from '../src/utils/jwt.js';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { buildSessionReview } from '../src/utils/sessionReview.js';
import Review from '../src/models/sessionReview.model.js';
import { ReviewEvent, ReviewInspection } from '../src/models/reviewModeration.model.js';
import { reviewApiEnabled } from '../src/utils/reviewApi.js';

const oid = () => new mongoose.Types.ObjectId();
const same = (a, b) => String(a) === String(b);

// Synthetic history is private to this generated database. Only the newest
// session is open for a new review from each participant.
export async function createReviewPreviewData() {
  const db = mongoose.connection.db;
  if (!reviewApiEnabled(process.env, db?.databaseName)) throw new Error('Test database required');
  for (const model of [Review, ReviewEvent, ReviewInspection]) {
    await model.createCollection();
    await model.createIndexes();
  }
  const expiresAt = new Date(Date.now() + 15 * 60000);
  const people = ['driver','host'].map(role => ({
    role, userId: oid(), loginId: oid(), key: randomBytes(32).toString('hex')
  }));
  const [driver, owner] = people;
  await db.collection('users').insertMany(people.map(({ userId, role }) => ({
    _id: userId, name: 'Test ' + role, email: role + '@example.test', accountStatus: 'active',
    emailVerifiedAt: new Date(), role: role === 'driver' ? role : 'verified_host'
  })));
  await db.collection('authSessions').insertMany(people.map(({ userId, loginId }) => ({
    _id: loginId, userId, expiresAt, revokedAt: null
  })));
  const host = { _id: oid(), userId: owner.userId, status: 'approved' };
  await db.collection('hosts').insertOne(host);
  const stations = ['Cedar Court', 'Fern Grove', 'Maple Terrace', 'Orchard House', 'Lakeview Villa'];
  const records = stations.map((station, i) => {
    const f = sessionReviewFixture();
    f.host = host;
    f.charger.hostId = host._id;
    for (const item of [f.session, f.booking]) {
      item.driverId = driver.userId;
      item.hostId = host._id;
    }
    for (const r of [f.initial, f.final]) {
      r.verifiedBy = driver.userId;
      r.submittedBy = owner.userId;
    }
    for (const item of [f.session, f.initial, f.final]) {
      for (const value of Object.values(item)) if (value instanceof Date) value.setTime(+value - i * 3 * 86400000);
    }
    return { ...f, station };
  });
  for (const [collection, field] of [['chargingSessions','session'],['bookings','booking'],['chargers','charger']]) {
    await db.collection(collection).insertMany(records.map(row => row[field]));
  }
  await db.collection('meterReadings').insertMany(records.flatMap(row => [row.initial, row.final]));
  // Synthetic published scores are seeded directly. No moderator credential is issued.
  const moderator = oid(), login = oid();
  const history = [];
  for (const [index, row] of records.slice(1).entries()) {
    for (const person of people) {
      const rating = (person === driver ? [5, 4, 5, 5] : [4, 5, 4, 5])[index];
      history.push(buildSessionReview(person.userId, row, { rating }, new Date()));
    }
  }
  const reviews = await Review.create(history);
  await ReviewEvent.create(reviews.map(row => ({
    reviewId: row._id, actorType: 'admin', actorId: moderator, loginId: login, action: 'publish',
    previous: 'pending', state: 'published', revision: 1, reason: 'meets_guidelines'
  })));
  const sessionId = String(records[0].session._id);
  for (const person of people) person.token = generateAccessToken(person.userId, true, person.loginId);

  async function profile(person) {
    const sent = await Review.find({ authorId: person.userId }).select('_id sessionId rating').lean();
    const events = await ReviewEvent.find({ reviewId: { $in: sent.map(r => r._id) } })
      .select('reviewId state').sort({ revision: -1 }).lean();
    const sessions = records.map(({ station, session }) => {
      const row = sent.find(item => same(item.sessionId, session._id));
      const state = row ? events.find(event => same(event.reviewId, row._id))?.state : null;
      return { station, endedAt: session.endedAt.toISOString(), wh: session.energyConsumedWh,
        rating: row?.rating ?? null, state: row ? (state === 'published' ? 'published' : 'pending') : null };
    });
    return { role: person.role, sessionId, sessions };
  }
  return { people, profile, sessionId };
}
