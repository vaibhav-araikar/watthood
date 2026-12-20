import { parentPort, workerData } from 'node:worker_threads';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { newAdminToken, hashAdminToken } from '../src/utils/adminSecurity.js';
import { sources } from '../src/utils/adminAnalytics.js';
import { createControlledAnalyticsApp } from '../src/routes/adminAnalytics.routes.js';
import { createPaymentPreview } from './paymentPreviewData.mjs';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';

const oid = () => new mongoose.Types.ObjectId();
async function seedOperations(db) {
  const rows = Object.fromEntries(Object.keys(sources).map(key => [key, []]));
  const today = Math.floor((Date.now() + 19800000) / 86400000) * 86400000 - 19800000;
  for (let i = 0; i < 1284; i++) rows.users.push({ _id: oid(), accountStatus: i < 1142 ? 'active' : 'suspended' });
  for (let i = 0; i < 174; i++) rows.hosts.push({ _id: oid(), userId: rows.users[i]._id,
    status: i < 158 ? 'approved' : 'pending_review' });
  for (let i = 0; i < 186; i++) rows.chargers.push({ _id: oid(), hostId: rows.hosts[i % 158]._id,
    status: i < 168 ? 'approved' : 'pending_review', availabilityStatus: i < 12 ? 'occupied' : i < 148 ? 'available' : 'offline' });
  const closed = ['cancelled','rejected','expired','no_show'];
  const totals = [24,42,31,56,40,64,51];
  const completed = [18,30,23,39,34,51,20];
  let current = 0;
  for (let day = 0; day < 7; day++) {
    const at = new Date(Math.min(Date.now(), today - (6 - day) * 86400000 + 36000000));
    for (let i = 0; i < totals[day]; i++) {
      const { booking, session, initial, final } = sessionReviewFixture();
      const open = day === 6 && i >= completed[day];
      const status = i < completed[day] ? 'completed' : open ?
        (current++ < 12 ? 'in_progress' : i % 2 ? 'requested' : 'confirmed') : closed[i % closed.length];
      const charger = rows.chargers[status === 'in_progress' ? current - 1 : 12 + i];
      const driverId = rows.users[200 + i]._id;
      const host = rows.hosts[(status === 'in_progress' ? current - 1 : 12 + i) % 158];
      const common = { status, chargerId: charger._id, hostId: host._id, driverId };
      rows.bookings.push({ ...booking, ...common, createdAt: at });
      if (status === 'in_progress') {
        rows.chargingSessions.push({ bookingId: booking._id, ...common, energyConsumedWh: null });
      } else if (status === 'completed') {
        const wh = 5200 + ((day * 17 + i * 7) % 50) * 200;
        const meter = { chargerId: charger._id, submittedBy: host.userId, verifiedBy: driverId, recordedAt: at, verifiedAt: at };
        rows.chargingSessions.push({ ...session, ...common, checkedInAt: at, startedAt: at, endedAt: at,
          energyConsumedWh: wh, electricityCostPaise: wh * 8 / 10 });
        rows.meterReadings.push({ ...initial, ...meter }, { ...final, ...meter, readingWh: initial.readingWh + wh });
      }
    }
  }
  for (let i = 0; i < 7; i++) {
    const caseId = oid(), reporterId = rows.users[200 + i]._id;
    rows.disputes.push({ _id: caseId, kind: i < 4 ? 'dispute' : 'report', reporterId });
    rows.disputeEvents.push({ caseId, actorId: reporterId, action: 'opened', revision: 1 });
  }
  for (const [name, values] of Object.entries(rows)) {
    await db.createCollection(name);
    if (values.length) await db.collection(name).insertMany(values);
  }
}

// Each worker owns one Mongoose connection. Never switch databases on a running app.
async function run() {
  assert.ok(parentPort && ['finance','operations'].includes(workerData));
  const finance = workerData === 'finance';
  const name = (finance ? 'wh_test_pay_' : 'wh_test_analytics_') + randomBytes(10).toString('hex');
  let owned, server;
  let stage = 'replica set';
  try {
    assert.equal(process.env.NODE_ENV, 'test');
    const uri = process.env.WATTHOOD_TEST_MONGO_URI;
    assert.match(uri, /^mongodb(\+srv)?:\/\//);
    process.env.ADMIN_ANALYTICS_API_TEST_ENABLED = 'true';
    process.env[finance ? 'ADMIN_FINANCE_TEST_ENABLED' : 'ADMIN_ANALYTICS_TEST_ENABLED'] = 'true';
    await mongoose.connect(uri, { dbName: name, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000 });
    const db = mongoose.connection.db;
    assert.equal(db.databaseName, name);
    assert.match(name, /^wh_test_(analytics|pay)_[a-f0-9]{20}$/);
    const hello = await db.command({ hello: 1 });
    assert.ok(hello.setName || hello.msg === 'isdbgrid');
    assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
    owned = db;
    stage = 'synthetic data';
    const adminId = oid(), token = newAdminToken();
    const grant = { _id: adminId, role: 'analyst', permission: 'analytics:read', enabled: true };
    if (finance) {
      await createPaymentPreview();
      grant.financeAccount = (await db.collection('paymentCheckouts').findOne({})).account;
      await db.collection('testFinanceScope').insertOne({ _id: 'merchant', account: grant.financeAccount });
    } else await seedOperations(db);
    stage = 'test login';
    await db.collection('admins').insertOne({ _id: adminId, role: 'analyst', status: 'active' });
    await db.collection('adminSessions').createIndex({ tokenHash: 1 }, { unique: true });
    await db.collection('adminSessions').insertOne({ adminId, tokenHash: hashAdminToken(token),
      revokedAt: null, expiresAt: new Date(Date.now() + 1800000) });
    await db.collection('testAnalyticsGrants').insertOne(grant);
    await db.createCollection('testAnalyticsAccess');
    stage = 'API startup';
    const app = await createControlledAnalyticsApp();
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    parentPort.postMessage({ port: server.address().port, token });
    await once(parentPort, 'message');
  } catch {
    parentPort.postMessage({ failed: stage });
    process.exitCode = 1;
  } finally {
    try {
      if (server?.listening) await new Promise(resolve => server.close(resolve));
      if (owned) {
        assert.equal(mongoose.connection.db, owned);
        assert.equal(owned.databaseName, name);
        assert.equal(await owned.dropDatabase(), true);
        console.log('PASS: Temporary ' + workerData + ' dashboard database removed');
      }
    } catch {
      console.error('Cleanup failed. Inspect only ' + name);
      process.exitCode = 1;
    } finally {
      await mongoose.disconnect();
      parentPort.close();
    }
  }
}
await run();
