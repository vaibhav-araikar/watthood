import mongoose from 'mongoose';
import { hasAdminPermission } from '../utils/adminSecurity.js';
import { validCaseId } from '../utils/disputeIntake.js';
import { analyticsEnabled, buildOperationsSnapshot, sources, rowLimit } from '../utils/adminAnalytics.js';

class AnalyticsError extends Error {
  constructor(status, check, code) {
    super('Analytics unavailable');
    this.status = status;
    // Keep diagnostics out of serialized errors. Never copy a database message, URI or document.
    Object.defineProperty(this, 'check', { value: check });
    if (Number.isSafeInteger(code)) Object.defineProperty(this, 'dbCode', { value: code });
  }
}

function reject(status, check) {
  throw new AnalyticsError(status, check);
}

// Accept a server-authenticated admin context only. Never accept a client-supplied role or filter.
export async function getTestOperationsSnapshot(auth) {
  const connection = mongoose.connection;
  const db = connection.db;
  function checkGate() {
    if (!db || db !== connection.db || connection.readyState !== 1 ||
        !analyticsEnabled(process.env, db.databaseName)) reject(503, 'activation');
  }
  checkGate();
  if (!validCaseId(auth?.admin?.id) || !validCaseId(auth?.sessionId)) reject(401, 'identity');
  const adminId = new mongoose.Types.ObjectId(String(auth.admin.id));
  const sessionId = new mongoose.Types.ObjectId(String(auth.sessionId));
  const required = [...Object.keys(sources), 'testAnalyticsAccess'];
  let check = 'catalog';
  try {
    // Use the same unfiltered catalog operation as the isolated database preflight.
    const catalog = await db.listCollections({}, { nameOnly: true }).toArray();
    const existing = new Set(catalog.filter(row => row.type === 'collection').map(row => row.name));
    if (!required.every(name => existing.has(name))) reject(503, 'missing-collection');
    check = 'transaction';
    return await connection.transaction(async session => {
      checkGate();
      async function lock(name, filter, status, label) {
        check = label;
        const result = await db.collection(name).updateOne(filter, { $inc: { __v: 1 } }, { session });
        if (result.modifiedCount !== 1) reject(status, label);
      }
      const login = { _id: sessionId, adminId, revokedAt: null, expiresAt: { $gt: new Date() } };
      await lock('adminSessions', login, 401, 'login');
      check = 'account';
      const account = await db.collection('admins').findOne({ _id: adminId, status: 'active' },
        { projection: { role: 1 }, session });
      const role = account?.role;
      if (!account) reject(403, 'account');
      if (typeof role !== 'string' || !hasAdminPermission(role, 'admin:access') ||
          !hasAdminPermission(role, 'analytics:read')) reject(403, 'permission');
      await lock('admins', { _id: adminId, role, status: 'active' }, 403, 'account-lock');
      await lock('testAnalyticsGrants', { _id: adminId, role, permission: 'analytics:read', enabled: true }, 403, 'grant');

      const asOf = new Date();
      const data = {};
      for (const [name, fields] of Object.entries(sources)) {
        check = 'read-' + name;
        const projection = Object.fromEntries(fields.split(' ').map(field => [field, 1]));
        const filter = name === 'meterReadings' ? {
          readingType: { $in: ['initial', 'final'] }, verificationStatus: 'verified'
        } : {};
        data[name] = await db.collection(name).find(filter, { projection, session, maxTimeMS: 5000 })
          .limit(rowLimit + 1).toArray();
        if (data[name].length > rowLimit) reject(409, 'row-limit');
      }
      check = 'reconciliation';
      const result = buildOperationsSnapshot(data, asOf);
      check = 'login-recheck';
      if (!await db.collection('adminSessions').findOne({ ...login, expiresAt: { $gt: new Date() } },
        { session, projection: { _id: 1 } })) reject(401, check);
      checkGate();
      check = 'audit-insert';
      await db.collection('testAnalyticsAccess').insertOne({
        action: 'analytics.overview.read', adminId, sessionId, role, asOf
      }, { session });
      checkGate();
      check = 'commit';
      return result;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error instanceof AnalyticsError) throw error;
    if (check === 'reconciliation' && error?.status === 409) reject(409, check);
    throw new AnalyticsError(503, check, error?.code);
  }
}
