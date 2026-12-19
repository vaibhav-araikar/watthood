import { DisputeInspection } from '../models/disputeLifecycle.model.js';
import { DisputeResponse, DisputeInvitation, DisputeEvidenceAccess } from '../models/disputeEvidence.model.js';
import { intakeError, validCaseId } from '../utils/disputeIntake.js';
import { inspectionWindowMs } from '../utils/disputeLifecycle.js';
import { parseResponse, responseHash, responseLimit, responseReceipt,
  sanitizeCaseImage, verifyResponseContent } from '../utils/disputeEvidence.js';

const deny = code => { throw intakeError(code); };
const fresh = now => ({ $gte: new Date(+now - inspectionWindowMs), $lte: now });

async function investigator(context, revision) {
  const { actorId, loginId, caseId, state, tx } = context;
  if (!Number.isSafeInteger(revision) || revision < 1) deny(400);
  if (state.status !== 'investigating' || state.revision !== revision) deny(409);
  if (!actorId.equals(state.assigneeId)) deny(403);
  const view = await DisputeInspection.findOne({ caseId, actorId, loginId, revision,
    createdAt: fresh(new Date()) }).select('_id').sort({ createdAt: -1 }).session(tx).lean();
  if (!view) deny(409);
  return view._id;
}

// A booking counterpart never receives reporter privileges. Reports stay one-sided.
async function counterpart({ db, tx, row, lock }) {
  if (row.kind !== 'dispute' || !['booking','meter','billing'].includes(row.category)) deny(404);
  const booking = await db.collection('bookings').findOne({ _id: row.bookingId, driverId: row.driverId,
    hostId: row.hostId, chargerId: row.chargerId }, { projection: { _id: 1 }, session: tx });
  if (!booking) deny(404);
  const host = await db.collection('hosts').findOne({ _id: row.hostId },
    { projection: { userId: 1 }, session: tx });
  if (!validCaseId(host?.userId) || row.driverId.equals(host.userId)) deny(404);
  if (row.reporterRole === 'driver' && row.reporterId.equals(row.driverId)) {
    await lock('hosts', { _id: row.hostId, userId: host.userId, status: 'approved' }, 404);
    await lock('users', { _id: host.userId, role: 'verified_host', accountStatus: 'active',
      emailVerifiedAt: { $type: 'date' } }, 404);
    return host.userId;
  }
  if (row.reporterRole === 'host' && row.reporterId.equals(host.userId)) {
    await lock('users', { _id: row.driverId, accountStatus: 'active', emailVerifiedAt: { $type: 'date' } }, 404);
    return row.driverId;
  }
  deny(404);
}

async function participant(context) {
  const { actorId, caseId, row, state, tx } = context;
  if (actorId.equals(row.reporterId)) return { side: 'reporter', invitationId: null };
  if (state.status !== 'investigating' || row.kind !== 'dispute') deny(404);
  const invite = await DisputeInvitation.findOne({ caseId, participantId: actorId, revision: state.revision,
    actorId: state.assigneeId }).session(tx).lean();
  if (!invite || !actorId.equals(await counterpart(context))) deny(404);
  return { side: 'respondent', invitationId: invite._id };
}

async function listEntries({ db, caseId, tx }) {
  const guard = await db.collection('testDisputeGuards').findOne({ _id: caseId }, { session: tx });
  const rows = await DisputeResponse.find({ caseId }).select('side createdAt +imageHash +contentHash')
    .sort({ _id: 1 }).limit(2 * responseLimit + 1).session(tx).lean();
  if (rows.length > 2 * responseLimit || rows.length !== (guard?.responseCount ?? 0)) deny(409);
  return rows;
}

// Called inside the very same guard write and transaction as resolution.
export async function requireReviewedResponses(context, now) {
  const { actorId, loginId, caseId, state, tx } = context;
  const rows = await listEntries(context);
  if (!rows.length) return;
  const accesses = await DisputeEvidenceAccess.find({ caseId, actorId, loginId, revision: state.revision,
    createdAt: fresh(now) }).select('responseId contentHash').session(tx).lean();
  const reviewed = new Set(accesses.map(a => String(a.responseId) + '/' + a.contentHash));
  for (const row of rows) {
    if (!reviewed.has(String(row._id) + '/' + row.contentHash)) deny(409);
    const stored = await DisputeResponse.findById(row._id).select('+text +imageHash +bytes +contentHash').session(tx);
    if (!stored) deny(409);
    verifyResponseContent(stored);
  }
}

// Bind to the existing lifecycle transaction so access checks and writes cannot drift apart.
export function evidenceOperations(withCase) {
  function inviteTestRespondent(auth, id, revision) {
    return withCase(auth, id, 'evidence', async context => {
      const { caseId, actorId, loginId, tx } = context;
      const inspectionId = await investigator(context, revision);
      const participantId = await counterpart(context);
      const existing = await DisputeInvitation.findOne({ caseId, revision }).session(tx).lean();
      if (existing && !existing.participantId.equals(participantId)) deny(409);
      if (!existing) {
        await DisputeInvitation.create([{ caseId, actorId, loginId, revision, participantId, inspectionId }], { session: tx });
      }
      return { invited: true, revision, replayed: Boolean(existing) };
    });
  }

  function getTestResponseWindow(auth, id) {
    return withCase(auth, id, 'participant', async context => {
      const { caseId, actorId, state, tx } = context;
      await participant(context);
      const used = await DisputeResponse.countDocuments({ caseId, actorId }).session(tx);
      return { revision: state.revision, remaining: state.status === 'resolved' ? 0 : Math.max(0, responseLimit - used) };
    });
  }

  function submitTestResponse(auth, id, body, file = null) {
    return withCase(auth, id, 'participant', async context => {
      const { db, caseId, actorId, loginId, state, tx } = context;
      const identity = await participant(context);
      const { requestId, revision, text } = parseResponse(body);
      const existing = await DisputeResponse.findOne({ actorId, requestId })
        .select('caseId revision createdAt +contentHash +imageHash').session(tx).lean();
      if (existing && (!existing.caseId.equals(caseId) || existing.revision !== revision)) deny(409);
      if (!existing && (state.status === 'resolved' || state.revision !== revision)) deny(409);
      if (!existing && await DisputeResponse.countDocuments({ caseId, actorId }).session(tx) >= responseLimit) deny(409);
      const image = await sanitizeCaseImage(file);
      const contentHash = responseHash(text, image?.imageHash);
      if (existing) {
        if (existing.contentHash !== contentHash) deny(409);
        return { ...responseReceipt(existing), replayed: true };
      }
      const [saved] = await DisputeResponse.create([{ caseId, actorId, loginId, ...identity,
        revision, requestId, text, contentHash, ...image }], { session: tx });
      const count = await db.collection('testDisputeGuards').updateOne({ _id: caseId },
        { $inc: { responseCount: 1 } }, { session: tx });
      if (count.modifiedCount !== 1) deny(409);
      return { ...responseReceipt(saved), replayed: false };
    });
  }

  function listTestResponses(auth, id, revision) {
    return withCase(auth, id, 'evidence', async context => {
      await investigator(context, revision);
      const rows = await listEntries(context);
      return rows.map(row => ({ ...responseReceipt(row), side: row.side }));
    });
  }

  function inspectTestResponse(auth, id, revision, responseId) {
    return withCase(auth, id, 'evidence', async context => {
      const { caseId, actorId, loginId, tx } = context;
      const inspectionId = await investigator(context, revision);
      if (!validCaseId(responseId)) deny(400);
      const record = await DisputeResponse.findOne({ _id: responseId, caseId })
        .select('+text +imageHash +bytes +contentHash').session(tx);
      if (!record) deny(404);
      verifyResponseContent(record);
      await DisputeEvidenceAccess.create([{ caseId, actorId, loginId, revision, inspectionId,
        responseId: record._id, contentHash: record.contentHash }], { session: tx });
      return { ...responseReceipt(record), side: record.side, text: record.text,
        image: record.bytes ? { contentType: 'image/jpeg', bytes: Buffer.from(record.bytes) } : null };
    });
  }
  return { inviteTestRespondent, getTestResponseWindow, submitTestResponse, listTestResponses, inspectTestResponse };
}
