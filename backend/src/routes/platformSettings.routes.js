import express from 'express';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { authenticateAdmin, requireAdminPermission } from '../middleware/adminAuth.middleware.js';
import { getTestPlatformSettings, changeTestPlatformSettings } from '../services/platformSettings.service.js';
import { SettingsError } from '../utils/platformSettings.js';
import { settingsPath, bodyLimit, readsPerMinute, editsPerMinute, requestStatus,
  settingsHttpEnabled, parseSettingsBody, settingsView, changeView, settingsFailure } from '../utils/platformSettingsApi.js';

function reject(res,status) {
  const failure = settingsFailure(status);
  return res.status(failure.status).json(failure.body);
}
function limitRequests(limit,byAdmin=false) {
  return rateLimit({ limit,windowMs:60000,standardHeaders:'draft-7',legacyHeaders:false,
    ...(byAdmin ? { keyGenerator:req => 'admin:'+req.adminAuth.admin.id } : {}),
    handler:(_req,res) => reject(res,429) });
}
async function requireSessionIndex(db) {
  try {
    const indexes = await db.collection('adminSessions').indexes();
    if (indexes.some(i => i.unique === true && !i.sparse && !i.partialFilterExpression &&
      !i.collation && i.expireAfterSeconds === undefined && Object.keys(i.key).length === 1 &&
      i.key.tokenHash === 1)) return;
  } catch { /* Block authentication if session uniqueness cannot be established. */ }
  throw new SettingsError(503);
}

// Construct only for a dedicated test database. The caller owns the loopback listener.
export async function createControlledSettingsApp() {
  const connection = mongoose.connection;
  const db = connection.db;
  const enabled = () => Boolean(db && connection.readyState === 1 && connection.db === db &&
    settingsHttpEnabled(process.env,db.databaseName));
  if (!enabled()) throw new SettingsError(503);
  await requireSessionIndex(db);
  const app = express();
  for (const key of ['x-powered-by','etag','trust proxy','query parser']) app.disable(key);
  app.enable('case sensitive routing');
  app.enable('strict routing');
  app.use((req,res,next) => {
    res.set({ 'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
      'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
      'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'" });
    if (!enabled()) return reject(res,404);
    const status = requestStatus(req);
    if (status !== 200) return reject(res,status);
    next();
  });
  app.use(limitRequests(100),async (_req,res,next) => {
    await requireSessionIndex(db);
    if (!enabled()) return reject(res,404);
    next();
  },authenticateAdmin,requireAdminPermission('admin:access'));

  // Both service calls recheck role, login and explicit grant inside the database transaction.
  app.get(settingsPath,limitRequests(readsPerMinute,true),async (req,res) => {
    if (!enabled()) return reject(res,404);
    const result = await getTestPlatformSettings(req.adminAuth);
    if (!enabled()) return reject(res,404);
    res.json({ success:true,data:settingsView(result) });
  });
  app.patch(settingsPath,limitRequests(editsPerMinute,true),
    express.raw({ type:'application/json',limit:bodyLimit,inflate:false }),async (req,res) => {
      if (!enabled()) return reject(res,404);
      const command = parseSettingsBody(req.body);
      const result = await changeTestPlatformSettings(req.adminAuth,command);
      if (!enabled()) return reject(res,404);
      res.json({ success:true,data:changeView(result,command) });
    });
  app.use((_req,res) => reject(res,404));
  app.use((error,_req,res,next) => {
    if (res.headersSent) return next(error);
    return reject(res,enabled() ? error?.status : 404);
  });
  return app;
}
