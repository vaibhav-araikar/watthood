import mongoose from 'mongoose';
import { hasAdminPermission } from '../utils/adminSecurity.js';
import { disputeApiEnabled } from '../utils/disputeApi.js';
import { validCaseId, intakeError } from '../utils/disputeIntake.js';
import { Dispute, DisputeEvent } from '../models/dispute.model.js';
import { DisputeStep, DisputeInspection } from '../models/disputeLifecycle.model.js';
import { DisputeResponse, DisputeInvitation, DisputeEvidenceAccess } from '../models/disputeEvidence.model.js';

const oid = value => new mongoose.Types.ObjectId(String(value));
const deny = code => { throw intakeError(code); };
const roles = ['operations_admin', 'support_admin', 'super_admin'];

// An isolated fixture has two named desks. Only their synthetic aliases may leave this service.
export async function getTestDisputeQueue(auth) {
  const connection = mongoose.connection, db = connection.db;
  const enabled = () => db && connection.db === db && connection.readyState === 1 &&
    disputeApiEnabled(process.env, db.databaseName) && process.env.DISPUTE_DESK_TEST_ENABLED === 'true';
  if (!enabled()) deny(503);
  if (!validCaseId(auth?.admin?.id) || !validCaseId(auth?.sessionId)) deny(401);
  const adminId = oid(auth.admin.id), loginId = oid(auth.sessionId);
  return connection.transaction(async session => {
    if (!enabled()) deny(503);
    async function lock(table, filter, status) {
      const result = await db.collection(table).updateOne(filter, { $inc: { __v: 1 } }, { session });
      if (result.modifiedCount !== 1) deny(status);
    }
    await lock('adminSessions', { _id: loginId, adminId, revokedAt: null, expiresAt: { $gt: new Date() } }, 401);
    const user = await db.collection('admins').findOne({ _id: adminId, status: 'active' },
      { session, projection: { role: 1 } });
    if (!user || !roles.includes(user.role) || !hasAdminPermission(user.role, 'admin:access')) deny(403);
    await lock('admins', { _id: adminId, role: user.role, status: 'active' }, 403);
    const grantFilter = { _id: adminId, role: user.role, enabled: true, permission: 'disputes:manage' };
    await lock('testDisputeGrants', grantFilter, 403);
    const grant = await db.collection('testDisputeGrants').findOne(grantFilter, { session });
    const canAssign = user.role === 'super_admin' && grant.canAssign === true;
    const agents = await db.collection('testDisputeDesk').find({}, { session }).limit(3).toArray();
    if (agents.length !== 2 || new Set(agents.map(a => a.alias)).size !== 2 ||
        agents.some(a => !['Investigator','Supervisor'].includes(a.alias))) deny(503);
    const alias = id => agents.find(a => a._id.equals(id))?.alias ?? null;
    const self = alias(adminId);
    if (!self) deny(403);
    const targets = [];
    if (canAssign) {
      for (const agent of agents) {
        const current = await db.collection('admins').findOne({ _id: agent._id, status: 'active' },
          { session, projection: { role: 1 } });
        if (!current || !roles.includes(current.role) || !hasAdminPermission(current.role, 'admin:access')) continue;
        if (await db.collection('testDisputeGrants').findOne({ _id: agent._id, role: current.role,
          enabled: true, permission: 'disputes:manage' }, { session })) {
          targets.push({ id: String(agent._id), alias: agent.alias });
        }
      }
    }
    const cases = await Dispute.find().select('kind category reporterId createdAt')
      .sort({ _id: 1 }).limit(51).session(session).lean();
    if (cases.length > 50) deny(409);
    const filter = { caseId: { $in: cases.map(c => c._id) } };
    async function events(model, fields = '') {
      const result = await model.find(filter).select('caseId actorId revision createdAt ' + fields)
        .sort({ _id: 1 }).limit(501).session(session).lean();
      if (result.length > 500) deny(409);
      return result;
    }
    const openings = await events(DisputeEvent, 'action');
    const steps = await events(DisputeStep, 'action status outcome assigneeId previous');
    const views = await events(DisputeInspection);
    const invites = await events(DisputeInvitation);
    const messages = await events(DisputeResponse, 'side');
    const accesses = await events(DisputeEvidenceAccess);
    const items = cases.map(row => {
      const ofCase = list => list.filter(e => e.caseId.equals(row._id));
      const start = ofCase(openings);
      if (start.length !== 1 || start[0].revision !== 1 || start[0].action !== 'opened' ||
          !start[0].actorId.equals(row.reporterId)) deny(409);
      const changes = ofCase(steps).sort((a, b) => a.revision - b.revision);
      let state = { status: 'opened', revision: 1, outcome: null };
      for (const event of changes) {
        if (event.revision !== state.revision + 1 || event.previous !== state.status ||
            !alias(event.assigneeId) || !alias(event.actorId)) deny(409);
        state = event;
      }
      function entry(event, action, actor = alias(event.actorId)) {
        if (!actor) deny(409);
        return { sequence: String(event._id), action, actor, revision: event.revision, at: event.createdAt.toISOString(),
          target: action === 'assign' ? alias(event.assigneeId) : null };
      }
      const history = [entry(start[0], 'opened', 'Reporter'),
        ...changes.map(e => entry(e, e.action)), ...ofCase(views).map(e => entry(e, 'inspect')),
        ...ofCase(invites).map(e => entry(e, 'invite')), ...ofCase(accesses).map(e => entry(e, 'read')),
        ...ofCase(messages).map(e => entry(e, 'respond', e.side === 'reporter' ? 'Reporter' : 'Respondent'))];
      history.sort((a, b) => a.at.localeCompare(b.at) || a.revision - b.revision || a.sequence.localeCompare(b.sequence));
      return { id: String(row._id), kind: row.kind, category: row.category, revision: state.revision,
        status: state.status, outcome: state.outcome, owner: alias(state.assigneeId),
        createdAt: row.createdAt.toISOString(), history: history.map(({ sequence, ...event }) => event) };
    });
    if (!enabled()) deny(503);
    return { self, canAssign, targets, items };
  }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
}
