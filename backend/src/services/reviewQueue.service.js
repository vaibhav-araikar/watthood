import mongoose from 'mongoose';
import Review from '../models/sessionReview.model.js';
import { ReviewEvent } from '../models/reviewModeration.model.js';
import { hasAdminPermission } from '../utils/adminSecurity.js';
import { validReviewId } from '../utils/sessionReview.js';
import { moderationError } from '../utils/reviewModeration.js';
import { reviewApiEnabled } from '../utils/reviewApi.js';

// Narrow, bounded queue for the synthetic dashboard. No inspection is implied by listing.
export async function listTestReviewQueue(auth) {
  const connection = mongoose.connection;
  const db = connection.db;
  const enabled = () => db && db === connection.db && connection.readyState === 1 &&
    reviewApiEnabled(process.env, db.databaseName);
  if (!enabled()) throw moderationError(503);
  if (!validReviewId(auth?.admin?.id) || !validReviewId(auth.sessionId)) throw moderationError(401);
  const adminId = new mongoose.Types.ObjectId(String(auth.admin.id));
  const loginId = new mongoose.Types.ObjectId(String(auth.sessionId));
  return connection.transaction(async tx => {
    if (!enabled()) throw moderationError(503);
    async function lock(collection, filter, status = 401) {
      const result = await db.collection(collection).updateOne(filter, { $inc: { __v: 1 } }, { session: tx });
      if (result.modifiedCount !== 1) throw moderationError(status);
    }
    await lock('adminSessions', { _id: loginId, adminId, revokedAt: null, expiresAt: { $gt: new Date() } });
    const admin = await db.collection('admins').findOne({ _id: adminId, status: 'active' },
      { projection: { role: 1 }, session: tx });
    if (!admin) throw moderationError(401);
    if (!['operations_admin','super_admin'].includes(admin.role) || !hasAdminPermission(admin.role, 'admin:access')) {
      throw moderationError(403);
    }
    await lock('admins', { _id: adminId, role: admin.role, status: 'active' });
    await lock('testReviewGrants', { _id: adminId, enabled: true, permission: 'reviews:moderate', role: admin.role }, 403);
    const rows = await Review.aggregate([
      { $match: { status: 'pending' } },
      { $sort: { createdAt: 1, _id: 1 } }, { $limit: 51 },
      { $project: { direction: 1, rating: 1, createdAt: 1 } },
      { $lookup: { from: ReviewEvent.collection.name, localField: '_id', foreignField: 'reviewId',
        pipeline: [{ $sort: { revision: -1 } }, { $limit: 10 },
          { $project: { _id: 0, revision: 1, action: 1, reason: 1, state: 1, createdAt: 1 } }],
        as: 'history' } }
    ]).session(tx);
    // This is a fixed-size fixture. Never show totals over a truncated review set.
    if (rows.length > 50) throw moderationError(409);
    return { items: rows.map(({ _id, direction, rating, createdAt, history }) => ({
      id: String(_id), direction, rating, createdAt, history,
      state: history[0]?.state ?? 'pending', revision: history[0]?.revision ?? 0
    })) };
  }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
}
