import mongoose from 'mongoose';
import { evidenceModels } from '../models/disputeEvidence.model.js';
import { evidenceOperations, requireReviewedResponses } from './disputeEvidence.service.js';
import { Dispute, DisputeEvent } from '../models/dispute.model.js';
import { DisputeStep, DisputeInspection } from '../models/disputeLifecycle.model.js';
import { hasAdminPermission } from '../utils/adminSecurity.js';
import { intakeError, validCaseId } from '../utils/disputeIntake.js';
import { advanceCase, inspectionWindowMs, parseCaseAction, sameCaseCommand, statusView }
  from '../utils/disputeLifecycle.js';

const oid = value => new mongoose.Types.ObjectId(String(value));
const deny = status => { throw intakeError(status); };
function enabled(db) {
  return db && mongoose.connection.readyState === 1 && mongoose.connection.db === db &&
    process.env.NODE_ENV === 'test' && process.env.DISPUTES_TEST_ENABLED === 'true' &&
    /^wh_test_disputes_[a-f0-9]{20}$/.test(db.databaseName);
}

async function requireIndexes(extra) {
  for (const model of [Dispute, DisputeEvent, DisputeStep, DisputeInspection, ...extra]) {
    const indexes = await model.collection.indexes();
    for (const [fields, options] of model.schema.indexes()) {
      if (!indexes.some(index => Boolean(index.unique) === Boolean(options.unique) && !index.sparse &&
        JSON.stringify(index.key) === JSON.stringify(fields) &&
        JSON.stringify(index.partialFilterExpression) === JSON.stringify(options.partialFilterExpression))) deny(503);
    }
  }
}

async function grant(context, adminId) {
  const { db, tx, lock } = context;
  const admin = await db.collection('admins').findOne({ _id: adminId, status: 'active' },
    { projection: { role: 1 }, session: tx });
  if (!admin || !['support_admin','operations_admin','super_admin'].includes(admin.role) ||
      !hasAdminPermission(admin.role, 'admin:access')) deny(403);
  const filter = { _id: adminId, enabled: true, role: admin.role, permission: 'disputes:manage' };
  const record = await db.collection('testDisputeGrants').findOne(filter, { projection: { canAssign: 1 }, session: tx });
  if (!record) deny(403);
  await lock('admins', { _id: adminId, role: admin.role, status: 'active' }, 403);
  await lock('testDisputeGrants', filter, 403);
  return admin.role === 'super_admin' && record.canAssign === true;
}

async function withCase(auth, id, mode, work) {
  const connection = mongoose.connection, db = connection.db;
  if (!enabled(db)) deny(503);
  const reporter = mode === 'reporter' || mode === 'participant';
  const evidence = mode === 'participant' || mode === 'evidence';
  const who = reporter ? auth?.userId : auth?.admin?.id;
  if ((reporter && auth?.scope !== 'account') || !validCaseId(who) || !validCaseId(auth?.sessionId)) deny(401);
  if (!validCaseId(id)) deny(400);
  const actorId = oid(who), loginId = oid(auth.sessionId), caseId = oid(id);
  try {
    await requireIndexes(evidence ? evidenceModels : []);
    return await connection.transaction(async tx => {
      if (!enabled(db)) deny(503);
      const lock = async (collection, filter, status = 401) => {
        const result = await db.collection(collection).updateOne(filter, { $inc: { __v: 1 } }, { session: tx });
        if (result.modifiedCount !== 1) deny(status);
      };
      const context = { db, tx, lock, actorId, loginId, caseId };
      const login = { _id: loginId, revokedAt: null, expiresAt: { $gt: new Date() } };
      const filter = { _id: caseId };
      if (reporter) {
        await lock('authSessions', { ...login, userId: actorId });
        await lock('users', { _id: actorId, accountStatus: 'active', emailVerifiedAt: { $type: 'date' } });
        if (mode === 'reporter') filter.reporterId = actorId;
      } else {
        await lock('adminSessions', { ...login, adminId: actorId });
        context.mayAssign = await grant(context, actorId);
      }
      const row = await Dispute.findOne(filter).select('category kind reporterId reporterRole driverId hostId bookingId chargerId').session(tx).lean();
      if (!row) deny(404);
      if (!await DisputeEvent.exists({ caseId, revision: 1, action: 'opened', actorId: row.reporterId }).session(tx)) deny(409);
      if (evidence || mode === 'inspect' || mode === 'change') {
        // Serialize access with reassignment without writing to the original case or audit rows.
        await db.collection('testDisputeGuards').updateOne({ _id: caseId },
          { $inc: { sequence: 1 } }, { session: tx, upsert: true });
      }
      const latest = await DisputeStep.findOne({ caseId }).sort({ revision: -1 }).session(tx).lean();
      const state = latest ?? { status: 'opened', revision: 1, assigneeId: null };
      if (state.revision !== 1 + await DisputeStep.countDocuments({ caseId }).session(tx)) deny(409);
      const result = await work({ ...context, row, state });
      if (!enabled(db)) deny(503);
      return result;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error.code === 11000) deny(409);
    deny([400,401,403,404,409].includes(error.status) ? error.status : 503);
  }
}

export function getTestCaseStatus(auth, id) {
  return withCase(auth, id, 'reporter', async ({ caseId, state }) => statusView(caseId, state));
}

export function getTestCaseSummary(auth, id) {
  return withCase(auth, id, 'summary', async ({ caseId, state, actorId, row }) => ({
    ...statusView(caseId, state), category: row.category, kind: row.kind,
    assignedToMe: actorId.equals(state.assigneeId)
  }));
}

export function inspectTestCase(auth, id, revision) {
  return withCase(auth, id, 'inspect', async ({ caseId, actorId, loginId, state, row, tx }) => {
    if (!Number.isSafeInteger(revision) || revision < 1) deny(400);
    if (state.revision !== revision || state.status !== 'investigating') deny(409);
    if (!actorId.equals(state.assigneeId)) deny(403);
    const record = await Dispute.findById(caseId).select('description').session(tx).lean();
    if (typeof record?.description !== 'string') deny(409);
    await DisputeInspection.create([{ caseId, actorId, loginId, revision }], { session: tx });
    return { ...statusView(caseId, state), category: row.category, description: record.description };
  });
}

export function changeTestCase(auth, id, body) {
  return withCase(auth, id, 'change', async context => {
    const { caseId, tx, actorId, loginId, mayAssign, state } = context;
    const command = parseCaseAction(body);
    const { action, requestId } = command;
    if (action === 'assign' && !mayAssign) deny(403);
    const prior = await DisputeStep.findOne({ actorId, requestId }).select('+requestId +finding').session(tx).lean();
    if (prior) {
      if (!prior.loginId.equals(loginId) || !sameCaseCommand(prior, caseId, command)) deny(409);
      return { ...statusView(caseId, prior), replayed: true };
    }
    const next = advanceCase(state, command, actorId, mayAssign);
    if (action === 'assign') await grant(context, oid(next.assigneeId));
    const entry = { caseId, actorId, loginId, requestId, action, previous: state.status, ...next };
    if (action === 'resolve') {
      const now = new Date();
      const view = await DisputeInspection.findOne({ caseId, actorId, loginId, revision: state.revision,
        createdAt: { $gte: new Date(+now - inspectionWindowMs), $lte: now } })
        .sort({ createdAt: -1 }).select('_id').session(tx).lean();
      if (!view) deny(409);
      await requireReviewedResponses(context, now);
      entry.finding = command.finding;
      entry.inspectionId = view._id;
    }
    await DisputeStep.create([entry], { session: tx });
    return { ...statusView(caseId, next), replayed: false };
  });
}

export const { inviteTestRespondent, getTestResponseWindow, submitTestResponse,
  listTestResponses, inspectTestResponse } = evidenceOperations(withCase);
