import mongoose from 'mongoose';
import Review from '../models/sessionReview.model.js';
import { ReviewEvent, ReviewInspection } from '../models/reviewModeration.model.js';
import { validReviewId, REVIEW_DIRECTIONS } from '../utils/sessionReview.js';
import { hasAdminPermission } from '../utils/adminSecurity.js';
import { moderationError, nextReviewState, parseReviewAction, summarizeRatings } from '../utils/reviewModeration.js';

const oid = value => new mongoose.Types.ObjectId(String(value));
const inspectionAge = 15 * 60 * 1000;

async function isolated(work) {
  const conn = mongoose.connection;
  const db = conn.db;
  if (process.env.NODE_ENV !== 'test' || conn.readyState !== 1 ||
      !/^wh_test_reviews_[a-f0-9]{20}$/.test(db?.databaseName)) throw moderationError(503);
  try {
    return await conn.transaction(async tx => {
      if (process.env.NODE_ENV !== 'test' || conn.db !== db) throw moderationError(503);
      const now = new Date();
      // Serialize with account suspension, grant changes and logout.
      const lock = async (name, filter, status = 401) => {
        const result = await db.collection(name).updateOne(filter, { $inc: { __v: 1 } }, { session: tx });
        if (result.modifiedCount !== 1) throw moderationError(status);
      };
      return work({ db, now, tx, lock });
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error.code === 11000) throw moderationError(409);
    throw error;
  }
}

async function moderator(auth, { db, tx, now, lock }) {
  if (!validReviewId(auth?.admin?.id) || !validReviewId(auth.sessionId)) throw moderationError(401);
  const actorId = oid(auth.admin.id);
  const loginId = oid(auth.sessionId);
  await lock('adminSessions', { _id: loginId, adminId: actorId, revokedAt: null, expiresAt: { $gt: now } });
  const admin = await db.collection('admins').findOne({ _id: actorId, status: 'active' },
    { session: tx, projection: { role: 1 } });
  if (!admin) throw moderationError(401);
  if (!['super_admin','operations_admin'].includes(admin.role) || !hasAdminPermission(admin.role, 'admin:access')) {
    throw moderationError(403);
  }
  await lock('admins', { _id: actorId, status: 'active', role: admin.role });
  // Synthetic test grant. Existing charger permissions never grant review access.
  await lock('testReviewGrants', { _id: actorId, role: admin.role, permission: 'reviews:moderate', enabled: true }, 403);
  return { actorId, loginId, actorType: 'admin' };
}

async function recipient(auth, { now, lock }) {
  if (auth?.scope !== 'account' || !validReviewId(auth.userId) || !validReviewId(auth.sessionId)) {
    throw moderationError(401);
  }
  const actorId = oid(auth.userId);
  const loginId = oid(auth.sessionId);
  await lock('authSessions', { _id: loginId, userId: actorId, revokedAt: null, expiresAt: { $gt: now } });
  await lock('users', { _id: actorId, accountStatus: 'active', emailVerifiedAt: { $type: 'date' } });
  return { actorId, loginId, actorType: 'recipient' };
}

async function current(id, tx, recipientId) {
  if (!validReviewId(id)) throw moderationError(400);
  const reviewId = oid(id);
  const filter = { _id: reviewId, status: 'pending' };
  if (recipientId) filter.recipientId = recipientId;
  const row = await Review.findOne(filter).select('_id rating direction').session(tx).lean();
  if (!row) throw moderationError(404);
  const last = await ReviewEvent.findOne({ reviewId }).sort({ revision: -1 }).session(tx).lean();
  return { row, reviewId, revision: last?.revision ?? 0, state: last?.state ?? 'pending',
    reportReason: last?.action === 'report' ? last.reason : null };
}

export function inspectTestReview(auth, id) {
  return isolated(async context => {
    const { actorId, loginId } = await moderator(auth, context);
    const { tx } = context;
    const { row, reviewId, state, revision, reportReason } = await current(id, tx);
    const content = await Review.collection.findOne({ _id: reviewId }, { session: tx, projection: { _id: 0, comment: 1 } });
    if (typeof content?.comment !== 'string') throw moderationError(409);
    await ReviewInspection.create([{ reviewId, actorId, loginId, revision }], { session: tx });
    return { id: String(reviewId), direction: row.direction, rating: row.rating, comment: content.comment,
      state, revision, reportReason };
  });
}

export function decideTestReview(auth, id, body) {
  return isolated(async context => {
    const actor = await moderator(auth, context);
    const { tx, now } = context;
    const change = parseReviewAction(body);
    const { reviewId, revision, state } = await current(id, tx);
    if (change.revision !== revision) throw moderationError(409);
    const viewed = await ReviewInspection.exists({ reviewId, actorId: actor.actorId, loginId: actor.loginId,
      revision, createdAt: { $gte: new Date(+now - inspectionAge), $lte: now } }).session(tx);
    if (!viewed) throw moderationError(409);
    const next = nextReviewState(state, change.action, change.reason);
    await ReviewEvent.create([{ ...actor, reviewId, revision: revision + 1, previous: state, state: next,
      action: change.action, reason: change.reason }], { session: tx });
    return { id: String(reviewId), revision: revision + 1, state: next };
  });
}

export function reportTestReview(auth, id, body) {
  return isolated(async context => {
    const actor = await recipient(auth, context);
    const { tx } = context;
    const change = parseReviewAction(body, true);
    const { reviewId, state, revision } = await current(id, tx, actor.actorId);
    const previous = await ReviewEvent.findOne({ reviewId, actorId: actor.actorId, action: 'report' }).session(tx).lean();
    if (previous) {
      if (change.reason !== previous.reason || previous.revision !== change.revision + 1) throw moderationError(409);
      return { accepted: true, replayed: true };
    }
    if (state !== 'published') throw moderationError(404);
    if (change.revision !== revision) throw moderationError(409);
    await ReviewEvent.create([{ ...actor, reviewId, revision: revision + 1, previous: state,
      state: nextReviewState(state, 'report', change.reason), action: 'report', reason: change.reason }], { session: tx });
    return { accepted: true, replayed: false };
  });
}

function publishedReviews(actorId, direction) {
  if (!REVIEW_DIRECTIONS.includes(direction)) throw moderationError(400);
  return [
    { $match: { recipientId: actorId, direction, status: 'pending' } },
    { $lookup: { from: ReviewEvent.collection.name, localField: '_id', foreignField: 'reviewId',
      pipeline: [{ $sort: { revision: -1 } }, { $limit: 1 }, { $project: { state: 1, revision: 1 } }], as: 'latest' } },
    { $match: { 'latest.0.state': 'published' } }
  ];
}

// Only the signed-in recipient can inspect their own rating. No public profiles here.
export function getTestRating(auth, direction) {
  return isolated(async context => {
    const { actorId } = await recipient(auth, context);
    const [summary] = await Review.aggregate([
      ...publishedReviews(actorId, direction),
      { $group: { _id: null, count: { $sum: 1 }, sum: { $sum: '$rating' } } }
    ]).session(context.tx);
    return summary ? summarizeRatings(summary.count, summary.sum) : summarizeRatings(0, 0);
  });
}

export function listTestReceivedReviews(auth, direction, before = null) {
  return isolated(async context => {
    const { actorId } = await recipient(auth, context);
    const pipeline = publishedReviews(actorId, direction);
    if (before !== null) {
      if (!validReviewId(before)) throw moderationError(400);
      pipeline[0].$match._id = { $lt: oid(before) };
    }
    const rows = await Review.aggregate([
      ...pipeline, { $sort: { _id: -1 } }, { $limit: 21 },
      { $project: { _id: 1, rating: 1, revision: { $arrayElemAt: ['$latest.revision', 0] } } }
    ]).session(context.tx);
    const items = rows.slice(0, 20).map(row => ({ id: String(row._id), rating: row.rating, revision: row.revision }));
    return { items, next: rows.length > 20 ? items.at(-1).id : null };
  });
}
