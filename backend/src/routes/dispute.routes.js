import express from 'express';
import { rateLimit } from 'express-rate-limit';
import mongoose from 'mongoose';
import { authenticate, requireVerifiedAccount } from '../middleware/auth.middleware.js';
import { authenticateAdmin } from '../middleware/adminAuth.middleware.js';
import { Dispute, DisputeEvent } from '../models/dispute.model.js';
import { DisputeStep, DisputeInspection } from '../models/disputeLifecycle.model.js';
import { evidenceModels } from '../models/disputeEvidence.model.js';
import { openTestCase, getTestCaseReceipt } from '../services/disputeIntake.service.js';
import {
  getTestCaseStatus, getTestResponseWindow, submitTestResponse, getTestCaseSummary, changeTestCase,
  inspectTestCase, inviteTestRespondent, listTestResponses, inspectTestResponse
} from '../services/disputeLifecycle.service.js';
import { intakeError } from '../utils/disputeIntake.js';
import {
  jsonLimit, uploadLimit, writeLimit, responseWriteLimit, disputeApiEnabled, localDisputeRequest,
  disputeId, revisionOnly, splitResponse, inspectionView, disputeError
} from '../utils/disputeApi.js';

function reject(res, status) {
  const result = disputeError({ status });
  return res.status(result.status).json(result.body);
}

const actor = req => req.auth ? 'account:' + req.auth.userId : 'admin:' + req.adminAuth.admin.id;
function limit(max, keyGenerator) {
  return rateLimit({ windowMs: 60000, limit: max, standardHeaders: 'draft-7', legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}), handler: (_req, res) => reject(res, 429) });
}

async function verifyIndexes() {
  try {
    for (const model of [Dispute, DisputeEvent, DisputeStep, DisputeInspection, ...evidenceModels]) {
      const actual = await model.collection.indexes();
      for (const [key, spec] of model.schema.indexes()) {
        if (!actual.some(index => !index.sparse && Boolean(index.unique) === Boolean(spec.unique) &&
            JSON.stringify(index.key) === JSON.stringify(key) &&
            JSON.stringify(index.partialFilterExpression) === JSON.stringify(spec.partialFilterExpression))) {
          throw intakeError(503);
        }
      }
    }
  } catch { throw intakeError(503); }
}

function requireJson(req, res, next) {
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(req.headers['content-type'] ?? '') ||
      (req.headers['content-encoding'] ?? 'identity') !== 'identity') return reject(res, 415);
  next();
}

function decodeJson(req, res, next) {
  try {
    const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(req.body));
    if (!body || typeof body !== 'object' || Array.isArray(body)) return reject(res, 400);
    req.body = body;
  } catch { return reject(res, 400); }
  next();
}

// This app is constructed only by the isolated test harness. No production mount.
export async function createControlledDisputeApp() {
  const db = mongoose.connection.db;
  const enabled = () => db && mongoose.connection.readyState === 1 && mongoose.connection.db === db &&
    disputeApiEnabled(process.env, db.databaseName);
  if (!enabled()) throw intakeError(503);
  await verifyIndexes();
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.disable('trust proxy');
  app.enable('case sensitive routing');
  app.enable('strict routing');
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" });
    if (!enabled() || !['GET','POST'].includes(req.method)) return reject(res, 404);
    if (!localDisputeRequest(req.socket, req.headers, req.method)) return reject(res, 403);
    if (req.originalUrl.includes('?') || (req.method === 'GET' &&
        (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0)))) return reject(res, 400);
    next();
  });
  app.use(limit(180));
  const read = limit(60, actor);
  const write = limit(writeLimit, actor);
  const account = [authenticate, requireVerifiedAccount];
  const json = max => [requireJson, express.raw({ type: () => true, limit: max, inflate: false }), decodeJson];
  const post = [write, ...json(jsonLimit)];
  const upload = [write, limit(responseWriteLimit, actor), ...json(uploadLimit)];
  const endpoint = work => async (req, res) => {
    if (!enabled()) return reject(res, 404);
    const data = await work(req, disputeId(req.params.id));
    if (!enabled()) return reject(res, 404);
    res.status(200).json({ success: true, data });
  };

  const user = '/api/v1/disputes/:id';
  const admin = '/api/v1/admin/disputes/:id';
  app.post('/api/v1/bookings/:id/disputes', ...account, ...post,
    endpoint((req, id) => openTestCase(req.auth, id, req.body)));
  app.get(user + '/receipt', ...account, read, endpoint((req, id) => getTestCaseReceipt(req.auth, id)));
  app.get(user, ...account, read, endpoint((req, id) => getTestCaseStatus(req.auth, id)));
  app.get(user + '/response-window', ...account, read, endpoint((req, id) => getTestResponseWindow(req.auth, id)));
  app.post(user + '/responses', ...account, ...upload, endpoint((req, id) => {
    const { input, file } = splitResponse(req.body);
    return submitTestResponse(req.auth, id, input, file);
  }));

  app.get(admin, authenticateAdmin, read, endpoint((req, id) => getTestCaseSummary(req.adminAuth, id)));
  app.post(admin + '/actions', authenticateAdmin, ...post,
    endpoint((req, id) => changeTestCase(req.adminAuth, id, req.body)));
  app.post(admin + '/inspect', authenticateAdmin, ...post,
    endpoint((req, id) => inspectTestCase(req.adminAuth, id, revisionOnly(req.body))));
  app.post(admin + '/invite', authenticateAdmin, ...post,
    endpoint((req, id) => inviteTestRespondent(req.adminAuth, id, revisionOnly(req.body))));
  app.post(admin + '/responses/list', authenticateAdmin, ...post,
    endpoint((req, id) => listTestResponses(req.adminAuth, id, revisionOnly(req.body))));
  app.post(admin + '/responses/:responseId/inspect', authenticateAdmin, ...post, endpoint(async (req, id) =>
    inspectionView(await inspectTestResponse(req.adminAuth, id, revisionOnly(req.body), disputeId(req.params.responseId)))));
  app.use((_req, res) => reject(res, 404));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    return reject(res, error?.status);
  });
  return app;
}
