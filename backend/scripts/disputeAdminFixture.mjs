import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { newAdminToken, hashAdminToken } from '../src/utils/adminSecurity.js';
import { disputeApiEnabled } from '../src/utils/disputeApi.js';
import { openTestCase } from '../src/services/disputeIntake.service.js';
import { changeTestCase, inspectTestCase, submitTestResponse } from '../src/services/disputeLifecycle.service.js';

const oid = () => new mongoose.Types.ObjectId();
const key = () => randomBytes(16).toString('hex');
export async function seedDisputeDesk(db) {
  if (db !== mongoose.connection.db || !disputeApiEnabled(process.env, db.databaseName) ||
      process.env.DISPUTE_DESK_TEST_ENABLED !== 'true') throw new Error('Unavailable');
  const expiresAt = new Date(Date.now() + 30 * 60000);
  const insert = (table, row) => db.collection(table).insertOne(row);
  async function agent(alias, role, enabled) {
    const adminId = oid(), login = oid(), token = newAdminToken();
    await insert('admins', { _id: adminId, name: alias, email: String(adminId) + '@example.test', role, status: 'active' });
    await insert('adminSessions', { _id: login, adminId, tokenHash: hashAdminToken(token), revokedAt: null, expiresAt });
    if (enabled) {
      await insert('testDisputeDesk', { _id: adminId, alias });
      await insert('testDisputeGrants', { _id: adminId, role, permission: 'disputes:manage',
        enabled: true, canAssign: role === 'super_admin' });
    }
    return { alias, adminId, login, token, key: randomBytes(32).toString('hex'),
      auth: { admin: { id: String(adminId) }, sessionId: String(login) } };
  }
  const investigator = await agent('Investigator', 'operations_admin', true);
  const supervisor = await agent('Supervisor', 'super_admin', true);
  const denied = await agent('Denied', 'super_admin', false);
  const { session, booking, host, charger, initial, final } = sessionReviewFixture();
  for (const [table, record] of [['bookings', booking], ['chargingSessions', session], ['hosts', host],
    ['chargers', charger], ['meterReadings', initial], ['meterReadings', final]]) await insert(table, record);
  async function member(userId, role) {
    const sessionId = oid();
    await insert('users', { _id: userId, role, accountStatus: 'active', emailVerifiedAt: new Date() });
    await insert('authSessions', { _id: sessionId, userId, expiresAt, revokedAt: null });
    return { scope: 'account', userId: String(userId), sessionId: String(sessionId) };
  }
  const driver = await member(booking.driverId, 'driver'), owner = await member(host.userId, 'verified_host');
  async function open(auth, category, description) {
    return (await openTestCase(auth, booking._id, { requestId: key(), category, description })).id;
  }
  async function act(person, id, action, revision, extra = {}) {
    await changeTestCase(person.auth, id, { action, revision, requestId: key(), ...extra });
  }
  const meter = await open(driver, 'meter', 'The session summary shows 3.5 kWh. Please check the final meter reading against the attached photo.');
  const sample = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="210">' +
    '<rect width="500" height="210" rx="18" fill="#22362e"/><rect x="23" y="49" width="454" height="112" rx="9" fill="#c2eec3"/>' +
    '<g font-family="sans-serif" font-weight="bold"><text x="27" y="32" fill="#8efaba" font-size="17">WATTHOOD  /  TEST METER</text>' +
    '<text x="44" y="125" fill="#183923" font-size="60">123.500 kWh</text>' +
    '<text x="27" y="193" fill="#c4dac8" font-size="16">SYNTHETIC READING</text></g></svg>')).png().toBuffer();
  const photo = await submitTestResponse(driver, meter, { revision: 1, requestId: key(),
    text: 'I recorded 120.000 kWh at the start and 123.500 kWh at the end.' }, { contentType: 'image/png', bytes: sample });
  const safety = await open(owner, 'safety', 'The cable was left across the access path. This is a synthetic safety report.');
  const billing = await open(owner, 'billing', 'Please check the electricity subtotal for this session.');
  await act(investigator, billing, 'claim', 1);
  await act(investigator, billing, 'investigate', 2);
  const access = await open(driver, 'charger_access', 'The gate was locked when I arrived.');
  await act(supervisor, access, 'claim', 1);
  const bookingCase = await open(driver, 'booking', 'Please check the scheduled time on the booking.');
  await act(supervisor, bookingCase, 'claim', 1);
  await act(supervisor, bookingCase, 'investigate', 2);
  await inspectTestCase(supervisor.auth, bookingCase, 3);
  await act(supervisor, bookingCase, 'resolve', 3, { outcome: 'inconclusive', finding: 'Private fixture finding' });
  return { investigator, supervisor, denied, meter, billing, safety, photo, owner };
}
