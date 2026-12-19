import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionReviewFixture } from '../scripts/sessionReviewFixture.mjs';
import { caseKind, parseIntake, participant, caseLinks, validCaseId, caseReceipt } from '../src/utils/disputeIntake.js';
import { Dispute, DisputeEvent } from '../src/models/dispute.model.js';
import { openTestCase, getTestCaseReceipt } from '../src/services/disputeIntake.service.js';

const body = { category: 'meter', description: 'Check the final reading', requestId: 'a'.repeat(32) };
const fixture = sessionReviewFixture();
const { booking, host, session } = fixture;
const driver = booking.driverId;
const status = code => e => e.status === code;
const reject = fields => assert.throws(() => parseIntake({ ...body, ...fields }), status(400));
const row = () => ({
  ...caseLinks('meter', booking, session), ...parseIntake(body), reporterId: driver, reporterRole: 'driver'
});

test('Derive case type from the six accepted categories', () => {
  for (const key of ['safety','conduct','charger_access']) assert.equal(caseKind(key), 'report');
  for (const key of ['booking','meter','billing']) assert.equal(caseKind(key), 'dispute');
  for (const category of ['other', 'constructor', ['safety'], null]) reject({ category });
});
test('Deny role, identity, status, evidence and finance overrides', () => {
  for (const key of ['action','reporterId','reporterRole','kind','bookingId','status','evidence','refundPaise','sessionId']) {
    reject({ [key]: 'override' });
  }
});
test('Require a plain request with all three fields', () => {
  for (const data of [null, {}, [], Object.create(body), { ...body, [Symbol()]: 1 }]) {
    assert.throws(() => parseIntake(data), status(400));
  }
  assert.equal(parseIntake(Object.assign(Object.create(null), body)).kind, 'dispute');
});
test('Require a stable 32-character lowercase request ID', () => {
  for (const requestId of ['a'.repeat(31), 'A'.repeat(32), 'g'.repeat(32), '', 123, { $ne: null }]) reject({ requestId });
});
test('Normalize Unicode, line endings and whitespace for replay', () => {
  assert.equal(parseIntake({ ...body, description: '  Cafe\u0301\r\nMeter \n' }).description, 'Café\nMeter');
});
test('Count Unicode code points and enforce the description limit', () => {
  const description = '🔋'.repeat(2000);
  assert.equal(parseIntake({ ...body, description }).description, description);
  reject({ description: 'a'.repeat(2001) });
  reject({ description: description + 'a' });
});
test('Reject blank, invisible, malformed and directional control input', () => {
  for (const description of [' ', '\u200B', '\u0000', 'a\u202E', '\uD800', null, []]) reject({ description });
});
test('Accept literal booking identifiers and reject filter objects', () => {
  assert.ok(validCaseId(driver) && validCaseId(String(driver)));
  for (const value of [null, 123, [String(driver)], { $gt: '' }, 'a'.repeat(23)]) assert.equal(validCaseId(value), false);
});
test('Resolve both participants exclusively from booking ownership', () => {
  assert.equal(participant(String(driver), booking, host), 'driver');
  assert.equal(participant(host.userId, booking, host), 'host');
  assert.throws(() => participant(booking.vehicleId, booking, host), status(404));
  assert.throws(() => participant(driver, booking, { ...host, userId: driver }), status(404));
  assert.throws(() => participant(driver, booking, { ...host, _id: driver }), status(404));
});
test('Keep cancelled booking and safety cases independent of charging', () => {
  for (const category of ['safety','booking','conduct','charger_access']) {
    const links = caseLinks(category, { ...booking, status: 'cancelled' }, null);
    assert.equal(links.sessionId, null);
  }
  assert.throws(() => caseLinks('safety', { ...booking, status: 'unknown' }), status(409));
});
test('Allow billing only on a matching completed session', () => {
  assert.equal(caseLinks('billing', booking, session).sessionId, session._id);
  assert.throws(() => caseLinks('billing', booking, null), status(409));
  assert.throws(() => caseLinks('billing', { ...booking, status: 'cancelled' }, session), status(409));
});
test('Permit meter challenges while final verification is pending', () => {
  const active = { ...booking, status: 'in_progress' };
  for (const state of ['in_progress','awaiting_final_verification']) {
    const charging = { ...session, status: state };
    assert.equal(caseLinks('meter', active, charging).sessionId, session._id);
    assert.throws(() => caseLinks('billing', active, charging), status(409));
  }
  assert.throws(() => caseLinks('meter', active, session), status(409));
});
test('Reject inconsistent session relationships', () => {
  for (const field of ['bookingId','driverId','hostId','vehicleId','chargerId']) {
    assert.throws(() => caseLinks('meter', booking, { ...session, [field]: session._id }), status(409));
  }
});
test('Only the receipt allowlist leaves the case model', async () => {
  const doc = new Dispute({ ...row(), createdAt: new Date() });
  await doc.validate();
  assert.deepEqual(doc.toJSON(), caseReceipt(doc));
  assert.deepEqual(Object.keys(doc.toJSON()).sort(), ['category','createdAt','id','kind','status']);
  assert.deepEqual(doc.toObject(), {});
  assert.equal(Dispute.schema.path('description').options.select, false);
  assert.equal(Dispute.schema.path('requestId').options.select, false);
});
test('Reject mismatched type, session linkage and reporter role', async () => {
  for (const overrides of [{ kind: 'report' }, { sessionId: null }, { reporterRole: 'host' }, { category: 'booking' }]) {
    await assert.rejects(new Dispute({ ...row(), ...overrides }).validate(), { name: 'ValidationError' });
  }
});
test('Protect case and event records from ordinary query mutations', async () => {
  for (const model of [Dispute, DisputeEvent]) {
    await assert.rejects(model.deleteMany({}), /append-only/);
    await assert.rejects(model.updateOne({}, {}), /append-only/);
  }
});
test('Bind opening audits to revision one without serializing actor identifiers', async () => {
  const data = { caseId: booking._id, actorId: driver, loginId: session._id, action: 'opened', revision: 1 };
  const event = new DisputeEvent(data);
  await event.validate();
  assert.deepEqual(event.toJSON(), {});
  await assert.rejects(new DisputeEvent({ ...data, revision: 2 }).validate(), { name: 'ValidationError' });
});
test('Refuse case creation and lookup without an isolated database', async () => {
  await assert.rejects(openTestCase({}, booking._id, body), status(503));
  await assert.rejects(getTestCaseReceipt({}, booking._id), status(503));
});
