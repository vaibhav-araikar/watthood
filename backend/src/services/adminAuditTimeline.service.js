import mongoose from 'mongoose';
import AdminAuditAccess from '../models/adminAuditAccess.model.js';
import { validCaseId } from '../utils/disputeIntake.js';
import { hasAdminPermission } from '../utils/adminSecurity.js';
import { auditEnabled, auditSources, auditQuery, auditPage, AuditUnavailable, sourceLimit } from '../utils/adminAuditTimeline.js';

// Only accept a server-authenticated admin context. No public route is mounted.
export async function getTestAuditTimeline(auth, input = {}) {
  const connection = mongoose.connection;
  const db = connection.db;
  function gate() {
    if (!db || connection.db !== db || connection.readyState !== 1 ||
        !auditEnabled(process.env, db.databaseName)) throw new AuditUnavailable(503);
  }
  gate();
  if (!validCaseId(auth?.admin?.id) || !validCaseId(auth?.sessionId)) throw new AuditUnavailable(401);
  const adminId = new mongoose.Types.ObjectId(String(auth.admin.id));
  const sessionId = new mongoose.Types.ObjectId(String(auth.sessionId));
  const binding = [db.databaseName, String(adminId), String(sessionId)];
  try {
    const catalog = await db.listCollections({}, { nameOnly: true }).toArray();
    const names = new Set(catalog.filter(r => r.type === 'collection').map(r => r.name));
    const required = [...Object.keys(auditSources),'admins','adminSessions','testAuditGrants','testAuditAccess'];
    if (!required.every(name => names.has(name))) throw new AuditUnavailable(503);
    const indexes = await db.collection('testAuditAccess').indexes();
    if (!indexes.some(row => !row.sparse && !row.partialFilterExpression && !row.unique &&
        JSON.stringify(row.key) === '{"adminId":1,"createdAt":-1}')) throw new AuditUnavailable(503);

    return await connection.transaction(async session => {
      gate();
      async function lock(collection, where, status) {
        // MongoDB equality also matches array elements. Require exact scalar records.
        const keys = Object.keys(where);
        const projection = Object.fromEntries(keys.map(k => [k, 1]));
        const row = await db.collection(collection).findOneAndUpdate(where, { $inc: { __v: 1 } },
          { session, projection, includeResultMetadata: false, returnDocument: 'after' });
        if (!row || keys.some(k => Array.isArray(row[k]) || !Object.hasOwn(row, k)) ||
            (collection === 'adminSessions' && !(row.expiresAt instanceof Date))) {
          throw new AuditUnavailable(status);
        }
      }
      const login = () => ({ _id: sessionId, adminId, revokedAt: null, expiresAt: { $gt: new Date() } });
      await lock('adminSessions', login(), 401);
      const admin = await db.collection('admins').findOne({ _id: adminId, status: 'active' },
        { projection: { role: 1 }, session });
      const role = admin?.role;
      if (typeof role !== 'string' || !hasAdminPermission(role,'admin:access') ||
          !hasAdminPermission(role,'audit:read')) throw new AuditUnavailable(403);
      await lock('admins', { _id: adminId, role, status: 'active' }, 403);
      await lock('testAuditGrants', { _id: adminId, role, enabled: true, permission: 'audit:read' }, 403);
      const query = auditQuery(input, binding, Date.now());
      const data = {};
      for (const [source, fields] of Object.entries(auditSources)) {
        const projection = Object.fromEntries(fields.split(' ').map(field => [field, 1]));
        data[source] = await db.collection(source).find({}, { projection, session, maxTimeMS: 5000 })
          .limit(sourceLimit + 1).toArray();
        if (data[source].length > sourceLimit) throw new AuditUnavailable(409);
      }
      const page = auditPage(data, db.databaseName, binding, query);
      await AdminAuditAccess.create([{ adminId, sessionId, action: 'audit.timeline.read',
        area: query.area, hours: query.hours, continued: query.offset > 0, returned: page.items.length }], { session });
      if (!await db.collection('adminSessions').findOne(login(), { projection: { _id: 1 }, session })) {
        throw new AuditUnavailable(401);
      }
      gate();
      return page;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error instanceof AuditUnavailable) throw error;
    throw new AuditUnavailable(503);
  }
}
