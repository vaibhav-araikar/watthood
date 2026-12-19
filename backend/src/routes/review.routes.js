import express from 'express';
import { rateLimit } from 'express-rate-limit';
import mongoose from 'mongoose';
import { authenticate, requireVerifiedAccount } from '../middleware/auth.middleware.js';
import { authenticateAdmin } from '../middleware/adminAuth.middleware.js';
import Review from '../models/sessionReview.model.js';
import { ReviewEvent } from '../models/reviewModeration.model.js';
import { submitTestSessionReview } from '../services/sessionReview.service.js';
import {
  inspectTestReview, decideTestReview, reportTestReview, getTestRating, listTestReceivedReviews
} from '../services/reviewModeration.service.js';
import {
  REVIEW_BODY_BYTES, REVIEW_WRITE_LIMIT, REVIEW_READ_LIMIT, reviewApiEnabled, localReviewRequest,
  reviewPathId, parseRatingQuery, requestError, safeReviewError
} from '../utils/reviewApi.js';

function reject(res, status) {
  const result = safeReviewError({ status });
  return res.status(result.status).json(result.body);
}

function limit(max, identity) {
  return rateLimit({
    windowMs: 60000, limit: max, standardHeaders: 'draft-7', legacyHeaders: false,
    ...(identity ? { keyGenerator: identity } : {}),
    handler: (_req, res) => reject(res, 429)
  });
}

async function verifyIndexes(model) {
  const indexes = await model.collection.indexes();
  for (const [fields, options] of model.schema.indexes()) {
    if (!options.unique) continue;
    const found = indexes.some(index => index.unique && !index.sparse &&
      JSON.stringify(index.key) === JSON.stringify(fields) &&
      JSON.stringify(index.partialFilterExpression) === JSON.stringify(options.partialFilterExpression));
    if (!found) throw requestError(503);
  }
}

function requireJson(req, res, next) {
  if (Object.keys(req.query).length) return reject(res, 400);
  if (!req.is('application/json') || (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')) {
    return reject(res, 415);
  }
  next();
}

const actor = req => req.auth ? 'user:' + req.auth.userId : 'admin:' + req.adminAuth.admin.id;
const endpoint = work => async (req, res) => {
  const data = await work(req);
  res.status(200).json({ success: true, data });
};

// Dedicated test app. The normal application does not import or mount these routes.
export async function createControlledReviewApp() {
  const db = mongoose.connection.db;
  const enabled = () => db && mongoose.connection.db === db && mongoose.connection.readyState === 1 &&
    reviewApiEnabled(process.env, db.databaseName);
  if (!enabled()) throw requestError(503);
  await verifyIndexes(Review);
  await verifyIndexes(ReviewEvent);
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.disable('trust proxy');
  app.enable('case sensitive routing');
  app.enable('strict routing');
  app.set('query parser', 'simple');
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
    if (!enabled()) return reject(res, 404);
    if (!localReviewRequest(req.socket, req.headers, req.method)) return reject(res, 403);
    if (!['GET','POST'].includes(req.method)) return reject(res, 404);
    if (req.method === 'GET' && (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0))) {
      return reject(res, 400);
    }
    next();
  });
  app.use(limit(180));
  const read = limit(REVIEW_READ_LIMIT, actor);
  const write = limit(REVIEW_WRITE_LIMIT, actor);
  const account = [authenticate, requireVerifiedAccount];
  const json = express.json({ limit: REVIEW_BODY_BYTES, strict: true, inflate: false });
  const post = [write, requireJson, json];
  app.post('/api/v1/charging-sessions/:id/reviews', ...account, ...post, endpoint(req =>
    submitTestSessionReview(req.auth, reviewPathId(req.params.id), req.body)));
  app.get('/api/v1/reviews/rating', ...account, read, endpoint(req =>
    getTestRating(req.auth, parseRatingQuery(req.query).direction)));
  app.get('/api/v1/reviews/received', ...account, read, endpoint(req => {
    const { direction, before } = parseRatingQuery(req.query, true);
    return listTestReceivedReviews(req.auth, direction, before);
  }));
  app.post('/api/v1/reviews/:id/report', ...account, ...post, endpoint(req =>
    reportTestReview(req.auth, reviewPathId(req.params.id), req.body)));
  app.post('/api/v1/admin/reviews/:id/inspect', authenticateAdmin, ...post, endpoint(req => {
    if (!req.body || Array.isArray(req.body) || Object.keys(req.body).length) throw requestError(400);
    return inspectTestReview(req.adminAuth, reviewPathId(req.params.id));
  }));
  app.post('/api/v1/admin/reviews/:id/decision', authenticateAdmin, ...post, endpoint(req =>
    decideTestReview(req.adminAuth, reviewPathId(req.params.id), req.body)));
  app.use((_req, res) => reject(res, 404));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const result = safeReviewError(error);
    res.status(result.status).json(result.body);
  });
  return app;
}
