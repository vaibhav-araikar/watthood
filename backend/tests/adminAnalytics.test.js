import mongoose from 'mongoose';
import { getTestOperationsSnapshot } from '../src/services/adminAnalytics.service.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionReviewFixture } from '../scripts/sessionReviewFixture.mjs';
import { analyticsEnabled, buildOperationsSnapshot, rowLimit, sources } from '../src/utils/adminAnalytics.js';

const now = new Date('2026-12-19T18:30:00.000Z');
const empty = () => Object.fromEntries(Object.keys(sources).map(key => [key, []]));
function completed(data = empty(), wh = 3500) {
  const { booking, session, initial, final } = sessionReviewFixture();
  booking.createdAt = new Date(+now - 60000);
  session.endedAt = now;
  session.energyConsumedWh = wh;
  initial.readingWh = 0;
  final.readingWh = wh;
  data.bookings.push(booking);
  data.chargingSessions.push(session);
  data.meterReadings.push(initial, final);
  return data;
}
const build = data => buildOperationsSnapshot(data, now);
const invalid = data => assert.throws(() => build(data), { status: 409 });

test('Require a dedicated analytics namespace and explicit test activation', () => {
  const name = 'wh_test_analytics_' + 'a'.repeat(20);
  const env = { NODE_ENV: 'test', ADMIN_ANALYTICS_TEST_ENABLED: 'true' };
  assert.equal(analyticsEnabled(env, name), true);
  for (const other of ['watthood_dev', name + 'x', name.slice(1), null]) assert.equal(analyticsEnabled(env, other), false);
  assert.equal(analyticsEnabled({ ...env, NODE_ENV: 'production' }, name), false);
  assert.equal(analyticsEnabled({ NODE_ENV: 'test' }, name), false);
});
test('Empty data has seven ordered India dates and zero counters', () => {
  const result = build(empty());
  assert.deepEqual(result.daily.map(d => d.date), Array.from({ length: 7 }, (_, i) => '2026-12-' + (14 + i)));
  assert.equal(result.daily.reduce((n,d) => n + d.energyWh, 0), 0);
  assert.equal(result.bookings.byStatus.no_show, 0);
});
test('Separate booking creation from delivery at midnight in India', () => {
  const result = build(completed());
  assert.equal(result.daily[5].bookingsCreated, 1);
  assert.deepEqual(result.daily[6], { date: '2026-12-20', bookingsCreated: 0, sessionsEndedAndCompleted: 1, energyWh: 3500 });
});
test('Old sessions stay in lifetime totals and outside the daily window', () => {
  const data = completed();
  data.bookings[0].createdAt = new Date(+now - 8 * 86400000);
  data.chargingSessions[0].endedAt = new Date(+now - 7 * 86400000);
  const result = build(data);
  assert.equal(result.charging.energyWh, 3500);
  assert.deepEqual(result.daily, build(empty()).daily);
});
test('Zero consumption is a valid completion', () => {
  assert.equal(build(completed(empty(), 0)).charging.completed, 1);
});
test('Reject unsafe accumulated Wh and invalid consumption', () => {
  invalid(completed(completed(empty(), Number.MAX_SAFE_INTEGER), 1));
  for (const wh of [-1, 0.1, null, NaN, '3500']) invalid(completed(empty(), wh));
});
test('Require a verified, independent, session-bound pair of meter readings', () => {
  for (const field of ['verificationStatus','sessionId','chargerId','readingType','readingWh','verifiedBy']) {
    const data = completed();
    data.meterReadings[0][field] = null;
    invalid(data);
  }
  const data = completed();
  data.meterReadings[1].verifiedBy = data.meterReadings[1].submittedBy;
  invalid(data);
});
test('Reject missing or duplicated completions and cross-charger links', () => {
  const missing = completed();
  missing.chargingSessions = [];
  invalid(missing);
  const duplicate = completed();
  duplicate.chargingSessions.push(duplicate.chargingSessions[0]);
  invalid(duplicate);
  const mismatch = completed();
  mismatch.bookings[0].chargerId = mismatch.bookings[0]._id;
  invalid(mismatch);
});
test('Active sessions differ from occupancy awaiting final verification or dispute', () => {
  const data = empty();
  for (const status of ['in_progress','awaiting_final_verification','disputed']) {
    const { booking, session, charger } = sessionReviewFixture();
    data.bookings.push({ ...booking, createdAt: now, status: 'in_progress' });
    data.chargingSessions.push({ ...session, status, energyConsumedWh: null });
    data.chargers.push({ ...charger, status: 'approved', availabilityStatus: 'available' });
  }
  const result = build(data);
  assert.deepEqual(result.charging, { active: 1, occupied: 3, completed: 0, energyWh: 0 });
  assert.equal(result.chargers.markedAvailable, 0);
});
test('Reject malformed dates, future delivery and unexpected booking states', () => {
  for (const value of [null, new Date(NaN), new Date(+now + 1)]) {
    const data = completed();
    data.chargingSessions[0].endedAt = value;
    invalid(data);
  }
  const data = completed();
  data.bookings[0].status = '__proto__';
  invalid(data);
});
test('Reject incomplete and oversized input without partial totals', () => {
  invalid({});
  invalid({ ...empty(), users: Array(rowLimit + 1).fill({}) });
});
test('Exclude archived chargers and count approval independently of availability', () => {
  const { charger } = sessionReviewFixture();
  const row = { ...charger, status: 'approved', availabilityStatus: 'available' };
  const data = { ...empty(), chargers: [row, { ...row, archivedAt: now }, { ...row, status: 'suspended' },
    { ...row, status: 'pending_review' }, { ...row, availabilityStatus: 'offline' }] };
  assert.deepEqual(build(data).chargers, { registered: 4, approved: 2, pending: 1, markedAvailable: 1 });
});
function history() {
  const data = empty();
  const { booking } = sessionReviewFixture();
  const caseId = booking._id, actorId = booking.hostId;
  data.disputes.push({ _id: caseId, kind: 'dispute', reporterId: booking.driverId });
  data.disputeEvents.push({ caseId, actorId: booking.driverId, action: 'opened', revision: 1 });
  const base = { caseId, actorId, assigneeId: actorId };
  data.disputeSteps.push(
    { ...base, revision: 4, previous: 'investigating', action: 'resolve', status: 'resolved', outcome: 'upheld' },
    { ...base, revision: 2, previous: 'opened', action: 'claim', status: 'assigned' },
    { ...base, revision: 3, previous: 'assigned', action: 'investigate', status: 'investigating' });
  return data;
}
test('Rebuild case status by revision without mutating the audit order', () => {
  const data = history();
  assert.deepEqual(build(data).cases, { pendingReports: 0, pendingDisputes: 0, resolvedReports: 0, resolvedDisputes: 1 });
  assert.equal(data.disputeSteps[0].revision, 4);
  data.disputes[0].kind = 'report';
  data.disputeSteps.shift();
  assert.equal(build(data).cases.pendingReports, 1);
});
test('Reject missing openings, wrong actors, invalid outcomes and gaps', () => {
  for (const mutate of [d => d.disputeEvents.pop(), d => d.disputeSteps.pop(),
    d => { d.disputeSteps[0].outcome = 'unknown'; }, d => { d.disputeSteps[0].actorId = d.disputes[0].reporterId; }]) {
    const data = history();
    mutate(data);
    invalid(data);
  }
});
test('Never expose source identifiers or private strings in aggregate results', () => {
  const data = completed();
  data.bookings[0].description = 'private-value';
  data.users.push({ email: 'private-value', accountStatus: 'active' });
  const view = build(data);
  assert.deepEqual(Object.keys(view).sort(), ['asOf','bookings','cases','chargers','charging','daily','hosts','timeZone','users']);
  assert.doesNotMatch(JSON.stringify(view), /private-value|[a-f0-9]{24}|@/i);
});
test('Unrecognized operational states cannot silently reduce counts', () => {
  invalid({ ...empty(), hosts: [{ status: 'future' }] });
  invalid({ ...empty(), users: [{ accountStatus: null }] });
  invalid({ ...empty(), chargers: [{ status: 'approved', availabilityStatus: 'future' }] });
});
test('Duplicate session identity cannot count delivery twice across bookings', () => {
  const data = completed(completed());
  data.chargingSessions[1]._id = data.chargingSessions[0]._id;
  data.meterReadings[2].sessionId = data.meterReadings[3].sessionId = data.chargingSessions[0]._id;
  invalid(data);
});

function catalogFixture(t, listCollections) {
  const old = { NODE_ENV: process.env.NODE_ENV, ADMIN_ANALYTICS_TEST_ENABLED: process.env.ADMIN_ANALYTICS_TEST_ENABLED };
  t.after(() => {
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.NODE_ENV = 'test';
  process.env.ADMIN_ANALYTICS_TEST_ENABLED = 'true';
  const db = { databaseName: 'wh_test_analytics_' + 'a'.repeat(20), listCollections };
  const transaction = t.mock.fn(async () => 'transaction reached');
  const connection = { db, readyState: 1, transaction };
  t.mock.getter(mongoose, 'connection', () => connection);
  const who = { admin: { id: 'a'.repeat(24) }, sessionId: 'b'.repeat(24) };
  return { run: () => getTestOperationsSnapshot(who), transaction };
}
const catalogRows = () => [...Object.keys(sources), 'testAnalyticsAccess'].map(name => ({ name, type: 'collection' }));

test('Analytics checks required names locally using an unfiltered metadata query', async t => {
  const { run } = catalogFixture(t, (filter, options) => {
    assert.deepEqual(filter, {});
    assert.deepEqual(options, { nameOnly: true });
    return { toArray: async () => [...catalogRows(), { name: 'extra', type: 'collection' }] };
  });
  assert.equal(await run(), 'transaction reached');
});

test('Views and unrelated collections cannot stand in for required sources or audit records', async t => {
  let rows;
  const { run, transaction } = catalogFixture(t, () => ({ toArray: async () => rows }));
  for (const missing of ['users', 'testAnalyticsAccess']) {
    rows = catalogRows().filter(row => row.name !== missing);
    rows.push({ name: missing, type: 'view' }, { name: 'unrelated', type: 'collection' });
    await assert.rejects(run(), { status: 503, check: 'missing-collection' });
  }
  assert.equal(transaction.mock.callCount(), 0);
});

test('Catalog errors fail closed without exposing URI, database message or credentials', async t => {
  const { run, transaction } = catalogFixture(t, () => {
    throw Object.assign(new Error('private-database-details'), { code: 13, status: 401 });
  });
  await assert.rejects(run(), error => {
    assert.equal(error.status, 503);
    assert.equal(error.check, 'catalog');
    assert.equal(error.dbCode, 13);
    assert.equal(error.message, 'Analytics unavailable');
    assert.deepEqual(JSON.parse(JSON.stringify(error)), { status: 503 });
    assert.doesNotMatch(error.stack, /private-database-details/);
    return true;
  });
  assert.equal(transaction.mock.callCount(), 0);
});
