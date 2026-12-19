import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { newAdminToken, hashAdminToken } from '../src/utils/adminSecurity.js';
import { buildSessionReview } from '../src/utils/sessionReview.js';
import { reviewApiEnabled } from '../src/utils/reviewApi.js';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import Review from '../src/models/sessionReview.model.js';
import { ReviewEvent, ReviewInspection } from '../src/models/reviewModeration.model.js';

const oid = () => new mongoose.Types.ObjectId();
const samples = [
  ['reported', 2, 'The host sent an access code in the review. Please contact me for the details.', 'privacy'],
  ['reported', 1, 'Visit my online store for a special discount on accessories!', 'spam'],
  ['pending', 5, 'The cable was ready when I arrived. The host showed me the meter before we started.'],
  ['pending', 4, 'The driver arrived on time and left the parking space tidy.'],
  ['pending', 3, 'The charger worked well, but the entrance was hard to find after dark.'],
  ['published', 5, 'Smooth check-in and clear communication throughout.'],
  ['published', 4, 'The host explained the setup clearly.'],
  ['removed', 1, 'Contact me for a discount on unrelated services.', 'spam'],
  ['rejected', 2, 'This is about a different booking.', 'unrelated']
];

export async function seedReviewDesk() {
  const db = mongoose.connection.db;
  if (!reviewApiEnabled(process.env, db?.databaseName)) throw new Error('Test database required');
  for (const model of [Review, ReviewEvent, ReviewInspection]) {
    await model.createCollection();
    await model.createIndexes();
  }
  const expiresAt = new Date(Date.now() + 30 * 60000);
  async function moderator(granted) {
    const adminId = oid(), login = oid(), token = newAdminToken(), role = 'operations_admin';
    await db.collection('admins').insertOne({ _id: adminId, name: 'Synthetic moderator', role, status: 'active',
      email: String(adminId) + '@example.test' });
    await db.collection('adminSessions').insertOne({ _id: login, adminId, tokenHash: hashAdminToken(token),
      expiresAt, revokedAt: null });
    if (granted) await db.collection('testReviewGrants').insertOne({ _id: adminId, permission: 'reviews:moderate', enabled: true, role });
    return { adminId, login, token, key: randomBytes(32).toString('hex') };
  }
  const moderatorAccount = await moderator(true), denied = await moderator(false);
  const driver = oid(), owner = oid();
  const host = { _id: oid(), userId: owner, status: 'approved' };
  await db.collection('hosts').insertOne(host);
  const recipients = {};
  for (const [direction, userId] of [['driver_to_host', owner], ['host_to_driver', driver]]) {
    const login = oid();
    await db.collection('users').insertOne({ _id: userId, accountStatus: 'active', emailVerifiedAt: new Date(),
      role: direction === 'driver_to_host' ? 'verified_host' : 'driver' });
    await db.collection('authSessions').insertOne({ _id: login, userId, expiresAt, revokedAt: null });
    recipients[direction] = { scope: 'account', userId: String(userId), sessionId: String(login) };
  }

  // Synthetic historical decisions use a distinct identity. Browser actions must
  // pass the real inspection and decision checks with their own login.
  const seedAdmin = oid(), seedLogin = oid();
  const submissions = [], history = [];
  for (const [i, [state, rating, comment, code]] of samples.entries()) {
    const fixture = sessionReviewFixture();
    fixture.host = host;
    fixture.charger.hostId = host._id;
    for (const row of [fixture.booking, fixture.session]) {
      row.driverId = driver;
      row.hostId = host._id;
    }
    for (const reading of [fixture.initial, fixture.final]) {
      reading.verifiedBy = driver;
      reading.submittedBy = owner;
    }
    const author = i % 2 ? owner : driver;
    const data = buildSessionReview(author, fixture, { rating, comment }, new Date());
    const createdAt = new Date(Date.now() - (samples.length - i) * 3600000);
    const reviewId = oid();
    submissions.push({ ...data, _id: reviewId, createdAt });
    let previous = 'pending', revision = 0;
    function event(action, reason, destination) {
      const reporting = action === 'report';
      history.push({ reviewId, action, reason, previous, state: destination, revision: ++revision,
        actorType: reporting ? 'recipient' : 'admin', actorId: reporting ? data.recipientId : seedAdmin,
        loginId: reporting ? oid() : seedLogin, createdAt: new Date(+createdAt + revision * 600000) });
      previous = destination;
    }
    if (state === 'rejected') event('reject', code, state);
    if (['published','reported','removed'].includes(state)) event('publish', 'meets_guidelines', 'published');
    if (['reported','removed'].includes(state)) event('report', code, 'reported');
    if (state === 'removed') event('remove', code, state);
  }
  await Review.create(submissions);
  await ReviewEvent.create(history);
  return { moderatorAccount, denied, recipients };
}
