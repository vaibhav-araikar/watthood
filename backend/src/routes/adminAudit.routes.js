import express from 'express';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { authenticateAdmin, requireAdminPermission } from '../middleware/adminAuth.middleware.js';
import { getTestAuditTimeline } from '../services/adminAuditTimeline.service.js';
import { AuditUnavailable } from '../utils/adminAuditTimeline.js';
import { auditPath, adminLimit, bodyLimit, auditHttpEnabled, requestStatus,
  parseAuditBody, auditView, auditFailure } from '../utils/adminAuditApi.js';

function reject(res, status) {
  const failure = auditFailure(status);
  return res.status(failure.status).json(failure.body);
}
function limitRequests(limit, keyGenerator) {
  return rateLimit({ limit, windowMs: 60000, standardHeaders: 'draft-7', legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}), handler: (_req,res) => reject(res,429) });
}
async function requireTokenIndex(db) {
  try {
    const indexes = await db.collection('adminSessions').indexes();
    if (indexes.some(index => index.unique === true && !index.sparse && !index.partialFilterExpression &&
        Object.keys(index.key).length === 1 && index.key.tokenHash === 1)) return;
  } catch { /* An unreadable catalog cannot establish session uniqueness. */ }
  throw new AuditUnavailable(503);
}

// The isolated verifier owns the listener. This module never mounts in the main app.
export async function createControlledAuditApp() {
  const connection = mongoose.connection;
  const db = connection.db;
  const enabled = () => Boolean(db && connection.readyState === 1 && connection.db === db &&
    auditHttpEnabled(process.env, db.databaseName));
  if (!enabled()) throw new AuditUnavailable(503);
  await requireTokenIndex(db);
  const app = express();
  for (const key of ['x-powered-by','etag','trust proxy','query parser']) app.disable(key);
  app.enable('strict routing');
  app.enable('case sensitive routing');
  app.use((req,res,next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
    if (!enabled()) return reject(res,404);
    const status = requestStatus(req);
    if (status !== 200) return reject(res,status);
    next();
  });
  app.post(auditPath, limitRequests(100), async (_req,res,next) => {
    await requireTokenIndex(db);
    if (!enabled()) return reject(res,404);
    next();
  }, authenticateAdmin, requireAdminPermission('audit:read'),
  limitRequests(adminLimit, req => 'admin:' + req.adminAuth.admin.id),
  express.raw({ type: 'application/json', limit: bodyLimit, inflate: false }), async (req,res) => {
    if (!enabled()) return reject(res,404);
    const input = parseAuditBody(req.body);
    const auth = req.adminAuth;
    const page = await getTestAuditTimeline(auth,input);
    if (!enabled()) return reject(res,404);
    const binding = [db.databaseName,String(auth.admin.id),String(auth.sessionId)];
    res.status(200).json({ success: true, data: auditView(page,binding) });
  });
  app.use((_req,res) => reject(res,404));
  app.use((error,_req,res,next) => {
    if (res.headersSent) return next(error);
    return reject(res, enabled() ? error?.status : 404);
  });
  return app;
}
