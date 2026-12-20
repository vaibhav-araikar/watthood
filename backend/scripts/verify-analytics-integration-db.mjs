import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { analyticsPaths } from '../src/utils/adminAnalyticsApi.js';
import { sources } from '../src/utils/adminAnalytics.js';
import { hashAdminToken, newAdminToken } from '../src/utils/adminSecurity.js';
import { createControlledAnalyticsApp } from '../src/routes/adminAnalytics.routes.js';
import { loadReport, safeMessage, money, energy, seriesTotal } from '../../admin/src/analytics/analyticsDashboard.js';
import { parseView, totals } from '../../frontend/src/pages/payments/paymentView.js';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { createPaymentPreview } from './paymentPreviewData.mjs';

const oid = () => new mongoose.Types.ObjectId();
const flags = ['ADMIN_ANALYTICS_API_TEST_ENABLED','ADMIN_ANALYTICS_TEST_ENABLED','ADMIN_FINANCE_TEST_ENABLED'];
const saved = new Map(flags.map(key => [key, process.env[key]]));
let stage = 'test gate';

async function operations(db, read, expectFailure) {
  stage = 'India calendar and completed session';
  const { booking, session, initial, final } = sessionReviewFixture();
  const day = 86400000, offset = 19800000;
  // Use a completed pair of days so a test crossing midnight still works.
  const midnight = Math.floor((Date.now() + offset) / day) * day - offset - day;
  const start = new Date(midnight - 600000), end = new Date(midnight + 600000);
  await db.collection('bookings').insertMany([
    { ...booking, createdAt: start },
    { status: 'expired', chargerId: booking.chargerId, createdAt: new Date(midnight - 10 * day) }
  ]);
  await db.collection('chargingSessions').insertOne({ ...session, checkedInAt: start, startedAt: start, endedAt: end });
  const meters = db.collection('meterReadings');
  await meters.insertMany([{ ...initial, recordedAt: start, verifiedAt: start }, { ...final, recordedAt: end, verifiedAt: end }]);
  const id = oid(), reviewer = oid();
  await db.collection('disputes').insertOne({ _id: id, reporterId: booking.driverId, kind: 'dispute' });
  await db.collection('disputeEvents').insertOne({ caseId: id, actorId: booking.driverId, revision: 1, action: 'opened' });
  const view = await read();
  const at = time => view.daily.find(row => row.date === new Date(+time + offset).toISOString().slice(0,10));
  assert.equal(view.bookings.total, 2);
  assert.equal(seriesTotal(view.daily,'bookingsCreated'), 1);
  assert.equal(at(start).bookingsCreated, 1);
  assert.equal(at(start).sessionsEndedAndCompleted, 0);
  assert.equal(at(end).bookingsCreated, 0);
  assert.equal(at(end).sessionsEndedAndCompleted, 1);
  assert.equal(energy(at(end).energyWh), '3.5');
  assert.equal(view.cases.pendingDisputes, 1);
  stage = 'case transitions and meter conflict';
  const step = { caseId: id, actorId: reviewer, assigneeId: reviewer };
  await db.collection('disputeSteps').insertMany([
    { ...step, revision: 2, previous: 'opened', action: 'claim', status: 'assigned' },
    { ...step, revision: 3, previous: 'assigned', action: 'investigate', status: 'investigating' },
    { ...step, revision: 4, previous: 'investigating', action: 'resolve', status: 'resolved',
      outcome: 'upheld', finding: 'private fixture' }
  ]);
  await meters.updateOne({ _id: final._id }, { $inc: { readingWh: 1 } });
  await expectFailure(409);
  await meters.updateOne({ _id: final._id }, { $set: { readingWh: final.readingWh } });
  const after = await read();
  assert.equal(after.cases.pendingDisputes, 0);
  assert.equal(after.cases.resolvedDisputes, 1);
  assert.equal(after.charging.energyWh, view.charging.energyWh);
  console.log('PASS: India midnight, seven-day versus lifetime counts, case refresh and meter conflict recovery');
}

async function finance(db, preview, read, expectFailure) {
  async function compare(net, due, fees) {
    const result = await read();
    const p = result.paise;
    assert.equal(money(p.netCollected), net);
    assert.equal(money(p.due), due);
    assert.equal(money(p.platformFees), fees);
    for (const [role, amounts] of Object.entries({
      driver: [p.due, p.netCollected, p.refunded],
      host: [p.hostUnreserved, p.hostPaid, p.hostOnHold],
      finance: [p.netCollected, p.hostPaid, p.refunded]
    })) {
      const rows = totals(parseView(await preview.history(role)));
      assert.deepEqual(rows.map(([, value]) => value), amounts);
    }
    return result;
  }
  stage = 'dashboard versus payment views';
  await compare('₹634.20', '₹188.16', '₹30.20');
  const pay = () => preview.pay('driver','WH-10524');
  await pay();
  const first = await compare('₹822.36', '₹0.00', '₹39.16');
  stage = 'paid invoice replay';
  await pay();
  const again = await read();
  assert.deepEqual(again.paise, first.paise);
  assert.deepEqual(again.counts, first.counts);
  assert.equal(again.counts.captured, 5);
  assert.equal(await db.collection('paymentCaptures').countDocuments(), 5);
  stage = 'merchant grant withdrawal';
  const grants = db.collection('testAnalyticsGrants');
  const grant = await grants.findOne({});
  await grants.updateOne({ _id: grant._id }, { $unset: { financeAccount: 1 } });
  await expectFailure(403);
  await grants.updateOne({ _id: grant._id }, { $set: { financeAccount: grant.financeAccount } });
  assert.deepEqual((await read()).paise, first.paise);
  console.log('PASS: Dashboard and three payment views agree before and after capture, replay and merchant grant recovery');
}

async function verify(surface, uri) {
  const isFinance = surface === 'finance';
  const name = (isFinance ? 'wh_test_pay_' : 'wh_test_analytics_') + randomBytes(10).toString('hex');
  let owned, server;
  try {
    stage = surface + ' temporary database';
    await mongoose.connect(uri, { dbName: name, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000 });
    const db = mongoose.connection.db;
    assert.equal(db.databaseName, name);
    assert.match(name, /^wh_test_(analytics|pay)_[a-f0-9]{20}$/);
    const hello = await db.command({ hello: 1 });
    assert.ok(hello.setName || hello.msg === 'isdbgrid');
    assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
    owned = db;
    const adminId = oid(), sessionId = oid(), token = newAdminToken();
    const grant = { _id: adminId, enabled: true, role: 'analyst', permission: 'analytics:read' };
    let preview;
    stage = surface + ' provisioning';
    if (isFinance) {
      preview = await createPaymentPreview();
      grant.financeAccount = (await db.collection('paymentCheckouts').findOne({})).account;
      await db.collection('testFinanceScope').insertOne({ _id: 'merchant', account: grant.financeAccount });
    } else {
      for (const source of Object.keys(sources)) await db.createCollection(source);
    }
    await db.collection('admins').insertOne({ _id: adminId, role: grant.role, status: 'active' });
    const sessions = db.collection('adminSessions');
    await sessions.createIndex({ tokenHash: 1 }, { unique: true });
    await sessions.insertOne({ _id: sessionId, adminId, tokenHash: hashAdminToken(token),
      revokedAt: null, expiresAt: new Date(Date.now() + 1800000) });
    await db.collection('testAnalyticsGrants').insertOne(grant);
    const access = await db.createCollection('testAnalyticsAccess');
    for (const key of flags) process.env[key] = 'true';
    const app = await createControlledAnalyticsApp();
    server = app.listen(0,'127.0.0.1');
    await once(server,'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const key = randomBytes(32).toString('hex');
    let reads = 0, lastStatus;
    // Exchange a synthetic dashboard key for the test login, as the preview bridge does.
    async function send(path, options) {
      assert.equal(path, analyticsPaths[surface]);
      assert.equal(options.headers.Authorization, 'Bearer ' + key);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.cache, 'no-store');
      const response = await fetch(origin + path, { ...options,
        headers: { ...options.headers, Authorization: 'Bearer ' + token, Origin: origin } });
      lastStatus = response.status;
      assert.match(response.headers.get('cache-control'), /no-store/);
      const text = await response.clone().text();
      assert.doesNotMatch(text, /private fixture|@example|whadm_|[a-f0-9]{24}|testAnalytics|tokenHash|sessionId|driverId|hostId/i);
      if (response.status !== 200) await response.body?.cancel();
      return response;
    }
    const request = () => loadReport(surface, key, AbortSignal.timeout(60000), send);
    async function read() {
      const result = await request();
      reads++;
      return result;
    }
    async function expectFailure(status) {
      lastStatus = null;
      await assert.rejects(request(), reason => reason === safeMessage(status));
      assert.equal(lastStatus, status);
      assert.equal(await access.countDocuments(), reads);
    }
    if (isFinance) await finance(db, preview, read, expectFailure);
    else await operations(db, read, expectFailure);
    stage = surface + ' audit and revocation';
    await sessions.updateOne({ _id: sessionId }, { $set: { revokedAt: new Date() } });
    await expectFailure(401);
    delete process.env.ADMIN_ANALYTICS_API_TEST_ENABLED;
    await expectFailure(404);
    const action = isFinance ? 'analytics.finance.read' : 'analytics.overview.read';
    assert.equal(await access.countDocuments({ adminId, sessionId, action }), reads);
    console.log('PASS: ' + surface + ' dashboard audit counts, revoked login and closed API');
  } finally {
    try {
      if (server?.listening) {
        const closed = new Promise(resolve => server.close(resolve));
        server.closeAllConnections();
        await closed;
      }
      if (owned) {
        assert.equal(mongoose.connection.db, owned);
        assert.equal(owned.databaseName, name);
        assert.equal(await owned.dropDatabase(), true);
        console.log('PASS: Temporary ' + surface + ' integration database removed');
      }
    } finally { await mongoose.disconnect(); }
  }
}
try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  await verify('operations',uri);
  await verify('finance',uri);
} catch (error) {
  const line = /verify-analytics-integration-db\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  const code = Number.isSafeInteger(error?.code) ? ' database code ' + error.code : '';
  console.error('FAIL: Analytics integration at ' + stage + (line ? ' line ' + line : '') + code);
  process.exitCode = 1;
} finally {
  for (const [key,value] of saved) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}
