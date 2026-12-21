import mongoose from 'mongoose';
import { caseDatabaseEnabled, coordinateCaseOpening } from '../utils/incidentReconciliation.js';
import { Dispute, DisputeEvent } from '../models/dispute.model.js';
import { validCaseId, intakeError, parseIntake, participant, caseLinks, caseReceipt } from '../utils/disputeIntake.js';

const oid = value => new mongoose.Types.ObjectId(String(value));
function enabled(db) {
  return db && mongoose.connection.readyState === 1 && mongoose.connection.db === db &&
    caseDatabaseEnabled(db.databaseName, process.env);
}
async function requireIndexes() {
  for (const model of [Dispute, DisputeEvent]) {
    const indexes = await model.collection.indexes().catch(() => { throw intakeError(503); });
    for (const [fields, options] of model.schema.indexes()) {
      if (!options.unique) continue;
      if (!indexes.some(index => index.unique && !index.sparse &&
        JSON.stringify(index.key) === JSON.stringify(fields) &&
        JSON.stringify(index.partialFilterExpression) === JSON.stringify(options.partialFilterExpression))) {
        throw intakeError(503);
      }
    }
  }
}

// The caller supplies server-authenticated account context, never body fields.
async function withReporter(auth, work) {
  const connection = mongoose.connection;
  const db = connection.db;
  if (!enabled(db)) throw intakeError(503);
  if (auth?.scope !== 'account' || !validCaseId(auth.userId) || !validCaseId(auth.sessionId)) throw intakeError(401);
  const actor = oid(auth.userId), login = oid(auth.sessionId);
  await requireIndexes();
  try {
    return await connection.transaction(async tx => {
      if (!enabled(db)) throw intakeError(503);
      const lock = async (name, filter, status = 401) => {
        const write = await db.collection(name).updateOne(filter, { $inc: { __v: 1 } }, { session: tx });
        if (write.modifiedCount !== 1) throw intakeError(status);
      };
      await lock('authSessions', { _id: login, userId: actor, revokedAt: null, expiresAt: { $gt: new Date() } });
      await lock('users', { _id: actor, accountStatus: 'active', emailVerifiedAt: { $type: 'date' } });
      const result = await work({ db, tx, actor, login, lock });
      if (!enabled(db)) throw intakeError(503);
      return result;
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error.code === 11000) throw intakeError(409);
    if ([400, 401, 404, 409, 503].includes(error.status)) throw intakeError(error.status);
    throw intakeError(503);
  }
}

async function receipt(row, actor, tx) {
  if (!row) throw intakeError(404);
  if (!await DisputeEvent.exists({ caseId: row._id, revision: 1, actorId: actor, action: 'opened' }).session(tx)) {
    throw intakeError(409);
  }
  return caseReceipt(row);
}

export function openTestCase(auth, bookingId, body) {
  return withReporter(auth, async ({ db, tx, actor, login, lock }) => {
    if (!validCaseId(bookingId)) throw intakeError(400);
    const input = parseIntake(body);
    const key = oid(bookingId);
    const previous = await Dispute.findOne({ reporterId: actor, requestId: input.requestId })
      .select('+description').session(tx).lean();
    if (previous) {
      if (!previous.bookingId.equals(key) || previous.category !== input.category ||
          previous.description !== input.description || previous.kind !== input.kind) throw intakeError(409);
      return { ...await receipt(previous, actor, tx), replayed: true };
    }
    const fields = { driverId: 1, hostId: 1, chargerId: 1, vehicleId: 1, status: 1 };
    const booking = await db.collection('bookings').findOne({ _id: key }, { projection: fields, session: tx });
    if (!booking || !validCaseId(booking.hostId)) throw intakeError(404);
    const host = await db.collection('hosts').findOne({ _id: booking.hostId }, { projection: { userId: 1 }, session: tx });
    const reporterRole = participant(actor, booking, host);
    if (reporterRole === 'host') {
      await lock('users', { _id: actor, role: 'verified_host' }, 404);
      await lock('hosts', { _id: host._id, userId: actor, status: 'approved' }, 404);
    }
    const session = ['meter', 'billing'].includes(input.category) ?
      await db.collection('chargingSessions').findOne({ bookingId: key },
        { projection: { ...fields, bookingId: 1 }, session: tx }) : null;
    const links = caseLinks(input.category, booking, session);
    await coordinateCaseOpening(booking, lock);
    const [row] = await Dispute.create([{ ...links, ...input, reporterId: actor, reporterRole }], { session: tx });
    await DisputeEvent.create([{ caseId: row._id, action: 'opened', revision: 1, actorId: actor, loginId: login }],
      { session: tx });
    return { ...caseReceipt(row), replayed: false };
  });
}

export function getTestCaseReceipt(auth, caseId) {
  return withReporter(auth, async ({ tx, actor }) => {
    if (!validCaseId(caseId)) throw intakeError(400);
    const row = await Dispute.findOne({ _id: oid(caseId), reporterId: actor })
      .select('kind category createdAt').session(tx).lean();
    return receipt(row, actor, tx);
  });
}
