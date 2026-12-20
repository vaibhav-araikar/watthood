import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { generateAccessToken } from '../src/utils/jwt.js';
import { Dispute } from '../src/models/dispute.model.js';
import { DisputeStep } from '../src/models/disputeLifecycle.model.js';
import { DisputeInvitation, DisputeResponse } from '../src/models/disputeEvidence.model.js';
import { openTestCase } from '../src/services/disputeIntake.service.js';
import { changeTestCase, inspectTestCase, inviteTestRespondent, getTestResponseWindow }
  from '../src/services/disputeLifecycle.service.js';

const key = () => randomBytes(16).toString('hex');
const oid = () => new mongoose.Types.ObjectId();

// Everything in this module belongs to a single isolated, synthetic run.
export async function createDisputePreviewData(db) {
  if (db !== mongoose.connection.db || !/^wh_test_disputes_[a-f0-9]{20}$/.test(db.databaseName) ||
      process.env.NODE_ENV !== 'test' || process.env.DISPUTES_TEST_ENABLED !== 'true' ||
      process.env.DISPUTES_API_TEST_ENABLED !== 'true') throw new Error('Preview unavailable');
  const expiresAt = new Date(Date.now() + 15 * 60000);
  const insert = (name, row) => db.collection(name).insertOne(row);
  async function user(role) {
    const userId = oid(), sessionId = oid();
    await insert('users', { _id: userId, role: role === 'host' ? 'verified_host' : 'driver',
      accountStatus: 'active', emailVerifiedAt: new Date(), name: 'Test participant', email: String(userId) + '@example.test' });
    await insert('authSessions', { _id: sessionId, userId, expiresAt, revokedAt: null });
    return { role, userId, key: randomBytes(32).toString('hex'), token: generateAccessToken(userId, true, sessionId),
      auth: { scope: 'account', userId: String(userId), sessionId: String(sessionId) } };
  }
  const driver = await user('driver'), host = await user('host'), people = [driver, host];
  const adminId = oid(), loginId = oid(), role = 'operations_admin';
  const admin = { admin: { id: String(adminId) }, sessionId: String(loginId) };
  await insert('admins', { _id: adminId, role, status: 'active' });
  await insert('adminSessions', { _id: loginId, adminId, expiresAt, revokedAt: null });
  await insert('testDisputeGrants', { _id: adminId, role, permission: 'disputes:manage', enabled: true });
  const stations = ['Cedar Court', 'Willow Park', 'Oak Terrace', 'Lake View'];
  const bookings = [];
  for (const [i, station] of stations.entries()) {
    const fixture = sessionReviewFixture();
    fixture.host.userId = host.userId;
    fixture.session.driverId = fixture.booking.driverId = driver.userId;
    fixture.initial.verifiedBy = fixture.final.verifiedBy = driver.userId;
    fixture.initial.submittedBy = fixture.final.submittedBy = host.userId;
    const endedAt = new Date(Date.now() - (2 + i * 48) * 3600000);
    const offset = +endedAt - Number(fixture.session.endedAt);
    for (const [table, row] of [['hosts', fixture.host], ['chargers', fixture.charger],
      ['bookings', fixture.booking], ['chargingSessions', fixture.session],
      ['meterReadings', fixture.initial], ['meterReadings', fixture.final]]) {
      for (const k of Object.keys(row)) if (row[k] instanceof Date) row[k] = new Date(+row[k] + offset);
      await insert(table, row);
    }
    bookings.push({ id: String(fixture.booking._id), station, endedAt: endedAt.toISOString() });
  }
  async function seed(person, index, category, mode) {
    const { id } = await openTestCase(person.auth, bookings[index].id, {
      category, requestId: key(), description: 'Private synthetic ' + category + ' case for ' + person.role
    });
    if (mode === 'opened') return id;
    const act = (action, revision, extra) => changeTestCase(admin, id, { action, revision, requestId: key(), ...extra });
    await act('claim', 1);
    await act('investigate', 2);
    await inspectTestCase(admin, id, 3);
    if (mode === 'resolved') await act('resolve', 3, { outcome: 'upheld', finding: 'Synthetic private finding' });
    if (mode === 'invite') await inviteTestRespondent(admin, id, 3);
    return id;
  }
  for (const [index, person] of people.entries()) {
    await seed(person, 3, 'booking', 'resolved');
    await seed(person, 2, 'charger_access', 'opened');
    person.primary = await seed(person, index, index ? 'billing' : 'meter', 'invite');
  }
  driver.invitation = host.primary;
  host.invitation = driver.primary;

  // Only the preview needs a directory. Do not return someone else's topic,
  // status, account, finding, description or attachments.
  async function directory(person) {
    const own = await Dispute.find({ reporterId: person.userId }).select('bookingId category')
      .sort({ _id: -1 }).limit(50).lean();
    const latest = await DisputeStep.find({ caseId: { $in: own.map(row => row._id) } })
      .select('caseId status revision').sort({ revision: 1 }).lean();
    const states = new Map(latest.map(row => [String(row.caseId), row.status]));
    const cases = own.map(row => ({ id: String(row._id), bookingId: String(row.bookingId),
      category: row.category, status: states.get(String(row._id)) ?? 'opened' }));
    // A handoff invalidates the old invitation. Check each case once against
    // the live response policy, including invitations created after startup.
    const latestInvites = await DisputeInvitation.aggregate([
      { $match: { participantId: person.userId } },
      { $group: { _id: '$caseId', revision: { $max: '$revision' }, last: { $max: '$_id' } } },
      { $sort: { last: -1 } }
    ]);
    const visible = [];
    for (const invite of latestInvites) {
      if (visible.length >= 50) break;
      const id = String(invite._id);
      try {
        const window = await getTestResponseWindow(person.auth, id);
        if (window.revision !== invite.revision) continue;
        const row = await Dispute.findById(invite._id).select('bookingId').lean();
        if (row && bookings.some(b => b.id === String(row.bookingId))) {
          visible.push({ id, bookingId: String(row.bookingId), status: 'invited' });
        }
      } catch (error) { if (error.status !== 404) throw error; }
    }
    cases.splice(1, 0, ...visible);
    cases.splice(51);
    const ownResponses = await DisputeResponse.find({ actorId: person.userId })
      .select('caseId').lean();
    for (const row of cases) row.sent = ownResponses.filter(r => String(r.caseId) === row.id).length;
    return { role: person.role, bookings, cases };
  }
  return { people, directory };
}
