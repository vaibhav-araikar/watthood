import express from 'express';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { authenticateAdmin, requireAdminPermission } from '../middleware/adminAuth.middleware.js';
import { getTestOperationsSnapshot, getTestFinancialSnapshot } from '../services/adminAnalytics.service.js';
import {
  readsPerMinute, analyticsPaths, analyticsSurface, analyticsFailure, requestStatus, analyticsView
} from '../utils/adminAnalyticsApi.js';

function reject(res, status) {
  const failure = analyticsFailure(status);
  return res.status(failure.status).json(failure.body);
}

function limiter(limit, keyGenerator) {
  return rateLimit({ limit, windowMs: 60000, standardHeaders: 'draft-7', legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}), handler: (_req, res) => reject(res, 429) });
}

async function requireSessionIndex(db) {
  try {
    const indexes = await db.collection('adminSessions').indexes();
    if (indexes.some(index => index.unique === true && !index.sparse && !index.partialFilterExpression &&
        Object.keys(index.key).length === 1 && index.key.tokenHash === 1)) return;
  } catch { /* An unreadable index catalog also prevents authentication. */ }
  throw Object.assign(new Error('Analytics unavailable'), { status: 503 });
}

// Only an isolated test harness constructs this app. It does not start a listener.
export async function createControlledAnalyticsApp() {
  const connection = mongoose.connection;
  const db = connection.db;
  const surface = analyticsSurface(process.env, db?.databaseName);
  const enabled = () => Boolean(surface && db && connection.readyState === 1 && db === connection.db &&
    analyticsSurface(process.env, db.databaseName) === surface);
  if (!enabled()) throw Object.assign(new Error('Analytics unavailable'), { status: 503 });
  await requireSessionIndex(db);
  const snapshot = surface === 'operations' ? getTestOperationsSnapshot : getTestFinancialSnapshot;
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.disable('trust proxy');
  app.enable('case sensitive routing');
  app.enable('strict routing');
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
    if (!enabled()) return reject(res, 404);
    const status = requestStatus(req, surface);
    if (status !== 200) return reject(res, status);
    next();
  });
  app.get(analyticsPaths[surface], limiter(100), async (_req, res, next) => {
    await requireSessionIndex(db);
    if (!enabled()) return reject(res, 404);
    next();
  }, authenticateAdmin, requireAdminPermission('analytics:read'),
  limiter(readsPerMinute, req => 'admin:' + req.adminAuth.admin.id), async (req, res) => {
    if (!enabled()) return reject(res, 404);
    const result = await snapshot(req.adminAuth);
    if (!enabled()) return reject(res, 404);
    res.status(200).json({ success: true, data: analyticsView(surface, result) });
  });
  app.use((_req, res) => reject(res, 404));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    return reject(res, enabled() ? error?.status : 404);
  });
  return app;
}
