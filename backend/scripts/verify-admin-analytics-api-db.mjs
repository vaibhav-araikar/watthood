import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { request } from 'node:http';
import mongoose from 'mongoose';
import { createControlledAnalyticsApp } from '../src/routes/adminAnalytics.routes.js';
import { newAdminToken, hashAdminToken } from '../src/utils/adminSecurity.js';
import { analyticsPaths, readsPerMinute } from '../src/utils/adminAnalyticsApi.js';
import { sources } from '../src/utils/adminAnalytics.js';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { createPaymentPreview } from './paymentPreviewData.mjs';

const oid = () => new mongoose.Types.ObjectId();
const gate = 'ADMIN_ANALYTICS_API_TEST_ENABLED';
const switches = { operations: 'ADMIN_ANALYTICS_TEST_ENABLED', finance: 'ADMIN_FINANCE_TEST_ENABLED' };
const saved = new Map([gate, ...Object.values(switches)].map(k => [k, process.env[k]]));
let stage = 'test environment';

async function verify(surface, uri) {
  const finance = surface === 'finance';
  const name = (finance ? 'wh_test_pay_' : 'wh_test_analytics_') + randomBytes(10).toString('hex');
  const path = analyticsPaths[surface];
  let owned, server;
  try {
    stage = surface + ' replica set';
    await mongoose.connect(uri, { dbName: name, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000 });
    const db = mongoose.connection.db;
    assert.equal(db.databaseName, name);
    assert.match(name, /^wh_test_(pay|analytics)_[0-9a-f]{20}$/);
    const hello = await db.command({ hello: 1 });
    assert.ok(hello.setName || hello.msg === 'isdbgrid');
    assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
    owned = db;
    const table = collection => db.collection(collection);
    const sessions = table('adminSessions'), grants = table('testAnalyticsGrants');
    const access = table('testAnalyticsAccess');
    const count = () => access.countDocuments();
    const index = () => sessions.createIndex({ tokenHash: 1 }, { unique: true });
    stage = surface + ' activation and session index';
    for (const flag of Object.values(switches)) process.env[flag] = 'true';
    delete process.env[gate];
    await assert.rejects(createControlledAnalyticsApp(), { status: 503 });
    process.env[gate] = 'true';
    await db.createCollection('adminSessions');
    await assert.rejects(createControlledAnalyticsApp(), { status: 503 });
    await index();
    process.env[switches[surface]] = 'false';
    await assert.rejects(createControlledAnalyticsApp(), { status: 503 });
    process.env[switches[surface]] = 'true';
    await db.createCollection('testAnalyticsAccess');

    stage = surface + ' fixtures';
    let account, preview, fixture;
    if (finance) {
      preview = await createPaymentPreview();
      account = (await table('paymentCheckouts').findOne({})).account;
      await table('testFinanceScope').insertOne({ _id: 'merchant', account });
    } else {
      for (const collection of Object.keys(sources)) await db.createCollection(collection);
      fixture = sessionReviewFixture();
      const { booking, session, initial, final, host, charger } = fixture;
      await table('users').insertOne({ accountStatus: 'active', email: 'private@example.test' });
      await table('hosts').insertOne(host);
      await table('chargers').insertOne({ ...charger, status: 'approved', availabilityStatus: 'available' });
      await table('bookings').insertOne({ ...booking, createdAt: session.checkedInAt });
      await table('chargingSessions').insertOne(session);
      await table('meterReadings').insertMany([initial, final]);
    }
    async function login(id) {
      const token = newAdminToken(), sessionId = oid();
      await sessions.insertOne({ _id: sessionId, adminId: id, tokenHash: hashAdminToken(token),
        expiresAt: new Date(Date.now() + 1800000), revokedAt: null });
      return { id, token, sessionId };
    }
    async function admin(role, enabled = true) {
      const id = oid();
      await table('admins').insertOne({ _id: id, role, status: 'active', email: String(id) + '@example.test' });
      await grants.insertOne({ _id: id, permission: 'analytics:read', role, enabled,
        ...(finance ? { financeAccount: account } : {}) });
      return login(id);
    }
    const analyst = await admin('analyst'), support = await admin('support_admin');
    const supervisor = await admin('super_admin', false);
    const app = await createControlledAnalyticsApp();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = server.address().port;
    const origin = 'http://127.0.0.1:' + port;
    async function call(expected, who = analyst, options = {}) {
      const headers = { 'X-WattHood-Analytics': '1', Origin: origin, ...options.headers };
      if (who) headers.Authorization = 'Bearer ' + who.token;
      const result = await new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, path: options.path ?? path,
          method: options.method ?? 'GET', headers, agent: false }, res => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', chunk => { body += chunk; });
          res.on('error', reject);
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
        });
        req.setTimeout(30000, () => req.destroy(new Error('Timeout')));
        req.on('error', reject);
        req.end(options.body);
      });
      if (result.status !== expected) {
        stage += ' expected ' + expected + ' received ' + result.status;
        assert.fail();
      }
      assert.equal(result.headers['cache-control'], 'private, no-store');
      assert.equal(result.headers['x-content-type-options'], 'nosniff');
      for (const header of ['etag','x-powered-by','access-control-allow-origin','set-cookie']) {
        assert.equal(result.headers[header], undefined);
      }
      assert.doesNotMatch(result.body, /@example|whadm_|test_|[0-9a-f]{24}|tokenHash|sessionId|adminId|stack|MongoDB/i);
      if (options.method === 'HEAD') return assert.equal(result.body, '');
      const response = JSON.parse(result.body);
      assert.equal(response.success, expected === 200);
      assert.deepEqual(Object.keys(response).sort(), [expected === 200 ? 'data' : 'message','success']);
      if (expected !== 200) assert.equal(typeof response.message, 'string');
      if (expected === 429) assert.ok(Number(result.headers['retry-after']) > 0);
      return response.data;
    }

    stage = surface + ' HTTP boundary';
    await call(404, analyst, { path: analyticsPaths[finance ? 'operations' : 'finance'] });
    for (const method of ['HEAD','POST','OPTIONS']) await call(404, analyst, { method });
    await call(400, analyst, { path: path + '?role=super_admin' });
    await call(400, analyst, { headers: { 'Content-Length': '2' }, body: '{}' });
    for (const headers of [{ Origin: 'https://example.test' }, { Host: 'localhost:' + port },
      { 'Sec-Fetch-Site': 'cross-site' }, { 'X-WattHood-Analytics': '0' }, { 'X-Forwarded-For': '127.0.0.1' }]) {
      await call(403, analyst, { headers });
    }
    await call(401, null);
    await call(401, { token: newAdminToken() });
    await call(403, support, { headers: { 'X-Admin-Role': 'super_admin' } });
    await call(403, supervisor);
    await grants.updateOne({ _id: supervisor.id }, { $set: { enabled: true } });
    if (finance) {
      await grants.updateOne({ _id: analyst.id }, { $unset: { financeAccount: 1 } });
      await call(403);
      await grants.updateOne({ _id: analyst.id }, { $set: { financeAccount: account } });
    }
    assert.equal(await count(), 0);
    console.log('PASS: ' + surface + ' activation, namespace, HTTP restrictions, admin authentication and grants');

    stage = surface + ' concurrent reads and audit';
    const [one, two] = await Promise.all([call(200), call(200, supervisor)]);
    assert.deepEqual({ ...one, asOf: two.asOf }, two);
    assert.equal(await count(), 2);
    const action = finance ? 'analytics.finance.read' : 'analytics.overview.read';
    assert.equal(await access.countDocuments({ action, adminId: analyst.id, sessionId: analyst.sessionId }), 1);
    if (finance) {
      assert.equal(one.paise.netCollected, 63420);
      assert.equal(one.paise.due, 18816);
      assert.equal(one.paise.hostOnHold, 10000);
      assert.equal(one.users, undefined);
      stage = 'simulated payment and reconciliation';
      await preview.pay('driver', 'WH-10524');
      const paid = await call(200);
      assert.equal(paid.paise.netCollected, 82236);
      assert.equal(paid.paise.platformFees, 3916);
      assert.equal(paid.paise.due, 0);
      assert.equal(paid.counts.captured, 5);
    } else {
      assert.equal(one.daily.length, 7);
      assert.equal(one.charging.energyWh, 3500);
      assert.equal(one.users.active, 1);
      assert.equal(one.bookings.byStatus.completed, 1);
      assert.equal(one.paise, undefined);
    }
    stage = surface + ' conflict and recovery';
    const before = await count();
    const source = table(finance ? 'invoicePostings' : 'meterReadings');
    const row = finance ? await source.findOne() : fixture.final;
    const field = finance ? 'receivableDebitPaise' : 'readingWh';
    await source.updateOne({ _id: row._id }, { $inc: { [field]: 1 } });
    await call(409);
    assert.equal(await count(), before);
    await source.updateOne({ _id: row._id }, { $set: { [field]: row[field] } });
    await call(200);
    assert.equal(await count(), before + 1);
    console.log('PASS: ' + surface + ' private totals, concurrent audit, conflicting data suppression and recovery');

    stage = surface + ' account limits and revocation';
    const limited = await admin('analyst'), sameAccount = await login(limited.id);
    const first = await count();
    for (let i = 0; i < readsPerMinute; i++) await call(200, limited);
    await call(429, sameAccount);
    assert.equal(await count(), first + readsPerMinute);
    await call(200, supervisor);
    const last = await count();
    await sessions.updateOne({ _id: analyst.sessionId }, { $set: { revokedAt: new Date() } });
    await call(401);
    await sessions.updateOne({ _id: supervisor.sessionId }, { $set: { expiresAt: new Date(0) } });
    await call(401, supervisor);
    await table('admins').updateOne({ _id: limited.id }, { $set: { status: 'suspended' } });
    await call(401, limited);
    await sessions.dropIndex('tokenHash_1');
    await call(503);
    await index();
    process.env[switches[surface]] = 'false';
    await call(404);
    process.env[switches[surface]] = 'true';
    process.env[gate] = 'false';
    await call(404);
    assert.equal(await count(), last);
    console.log('PASS: ' + surface + ' account limits, login revocation, suspension, index loss and shutdown');
  } finally {
    try {
      if (server?.listening) await new Promise(resolve => server.close(resolve));
      if (owned && owned === mongoose.connection.db && owned.databaseName === name) {
        assert.equal(await owned.dropDatabase(), true);
        console.log('PASS: Temporary ' + surface + ' analytics HTTP database removed');
      }
    } finally { await mongoose.disconnect(); }
  }
}

try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  await verify('operations', uri);
  await verify('finance', uri);
} catch (error) {
  const code = Number.isSafeInteger(error?.code) ? ' database code ' + error.code : '';
  const line = /verify-admin-analytics-api-db\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  console.error('FAIL: Analytics HTTP at ' + stage + (line ? ' line ' + line : '') + code);
  process.exitCode = 1;
} finally {
  for (const [k,v] of saved) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}
