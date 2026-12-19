import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { createControlledReviewApp } from '../src/routes/review.routes.js';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import Review from '../src/models/sessionReview.model.js';
import { ReviewEvent, ReviewInspection } from '../src/models/reviewModeration.model.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { newAdminToken, hashAdminToken } from '../src/utils/adminSecurity.js';
import { REVIEW_WRITE_LIMIT } from '../src/utils/reviewApi.js';

const name = 'wh_test_reviews_' + randomBytes(10).toString('hex');
const oid = () => new mongoose.Types.ObjectId();
const expiresAt = new Date(Date.now() + 3600000);
const disabled = e => e.status === 503;
const oldSecret = process.env.JWT_ACCESS_SECRET;
const oldFlag = process.env.REVIEWS_API_TEST_ENABLED;
let owned, server, origin;
let stage = 'isolated connection';
let requestNumber = 0;

async function request(token, path, expected, options = {}) {
  const method = options.method ?? 'POST';
  const headers = { 'X-WattHood-Review': '1', Origin: origin,
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
    ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}), ...options.headers };
  for (const key of Object.keys(headers)) if (headers[key] === null) delete headers[key];
  const response = await fetch(origin + '/api/v1' + path, {
    method, headers, redirect: 'error', signal: AbortSignal.timeout(30000),
    body: method === 'POST' ? options.raw ?? JSON.stringify(options.body ?? {}) : undefined
  });
  const number = ++requestNumber;
  if (response.status !== expected) stage += ' request ' + number + ' expected ' + expected + ', received ' + response.status;
  assert.equal(response.status, expected);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  const result = await response.json();
  if (expected !== 200) {
    assert.deepEqual(Object.keys(result).sort(), ['message','success']);
    assert.equal(result.success, false);
    assert.doesNotMatch(result.message, /@|private sample|mongodb|SyntaxError|CastError|stack|<script>/i);
    return;
  }
  assert.deepEqual(Object.keys(result).sort(), ['data','success']);
  assert.equal(result.success, true);
  return result.data;
}

try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
  delete process.env.REVIEWS_API_TEST_ENABLED;
  await mongoose.connect(uri, { dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_reviews_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  stage = 'activation and index checks';
  await assert.rejects(createControlledReviewApp(), disabled);
  process.env.REVIEWS_API_TEST_ENABLED = 'true';
  for (const model of [Review, ReviewEvent, ReviewInspection]) await model.createCollection();
  await assert.rejects(createControlledReviewApp(), disabled);
  await Review.createIndexes();
  await assert.rejects(createControlledReviewApp(), disabled);
  await ReviewEvent.createIndexes();
  await ReviewInspection.createIndexes();
  const app = await createControlledReviewApp();
  stage = 'synthetic login records';
  const insert = (key, row) => db.collection(key).insertOne(row);
  async function account(userId, role) {
    const login = oid();
    await insert('users', { _id: userId, accountStatus: 'active', emailVerifiedAt: new Date(), role,
      name: 'Synthetic participant', email: String(userId) + '@example.test' });
    await insert('authSessions', { _id: login, userId, expiresAt, revokedAt: null });
    return { login, token: generateAccessToken(userId, true, login), limited: generateAccessToken(userId, false, login) };
  }
  async function moderator(grant) {
    const adminId = oid(), login = oid(), token = newAdminToken();
    const role = 'operations_admin';
    await insert('admins', { _id: adminId, role, status: 'active', name: 'Test moderator', email: String(adminId) + '@example.test' });
    await insert('adminSessions', { _id: login, adminId, expiresAt, revokedAt: null, tokenHash: hashAdminToken(token) });
    if (grant) await insert('testReviewGrants', { _id: adminId, role, permission: 'reviews:moderate', enabled: true });
    return { login, token };
  }
  const { session, booking, host, charger, initial, final } = sessionReviewFixture();
  for (const [collection, record] of [['chargingSessions', session], ['bookings', booking], ['hosts', host],
    ['chargers', charger], ['meterReadings', initial], ['meterReadings', final]]) await insert(collection, record);
  const driver = await account(session.driverId, 'driver');
  const owner = await account(host.userId, 'verified_host');
  const stranger = await account(oid(), 'driver');
  const admin = await moderator(true);
  const other = await moderator(false);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  const submit = '/charging-sessions/' + session._id + '/reviews';
  const score = '/reviews/rating?direction=driver_to_host';
  const received = '/reviews/received?direction=driver_to_host';
  const get = { method: 'GET' };
  const input = { body: { rating: 5, comment: 'Private sample' } };
  const unrated = { count: 0, average: null };
  stage = 'origin, account scope and input boundaries';
  await request(null, submit, 401, input);
  await request(driver.limited, submit, 403, input);
  await request(admin.token, submit, 401, input);
  await request(stranger.token, submit, 404, input);
  await request(driver.token, submit, 403, { ...input, headers: { Origin: 'https://example.invalid' } });
  await request(driver.token, submit, 403, { ...input, headers: { Origin: null } });
  await request(driver.token, score, 403, { ...get, headers: { 'X-WattHood-Review': null } });
  await request(driver.token, submit, 415, { ...input, headers: { 'Content-Type': 'text/plain' } });
  await request(driver.token, submit, 413, { body: { rating: 5, comment: 'x'.repeat(5000) } });
  await request(driver.token, submit, 400, { raw: '{"private sample":' });
  await request(driver.token, submit, 400, { body: { ...input.body, recipientId: String(oid()) } });
  await request(driver.token, submit + '?rating=5', 400, input);
  await request(owner.token, score + '&direction=host_to_driver', 400, get);
  await request(owner.token, score + '&recipientId=' + oid(), 400, get);
  await request(owner.token, received + '&before=bad', 400, get);
  assert.equal(await Review.countDocuments(), 0);
  console.log('PASS: Isolated activation, required indexes, account authentication, origin, JSON and body limits');

  stage = 'concurrent submissions and private receipts';
  const both = await Promise.all([request(driver.token, submit, 200, input), request(driver.token, submit, 200, input)]);
  assert.equal(both[0].id, both[1].id);
  assert.equal(both.filter(row => !row.replayed).length, 1);
  assert.deepEqual(Object.keys(both[0]).sort(), ['id','replayed','status']);
  const id = both[0].id;
  assert.equal(both[0].status, 'pending');
  await request(driver.token, submit, 409, { body: { rating: 4 } });
  const reverse = await request(owner.token, submit, 200, { body: { rating: 3 } });
  assert.notEqual(reverse.id, id);
  assert.equal(await Review.countDocuments(), 2);
  assert.deepEqual(await request(owner.token, score, 200, get), unrated);
  assert.deepEqual(await request(owner.token, received, 200, get), { items: [], next: null });
  console.log('PASS: Concurrent review replay, conflict rejection, reciprocal submissions and pending isolation');

  stage = 'admin separation and session-bound decisions';
  const base = '/admin/reviews/' + id;
  const publish = { body: { action: 'publish', reason: 'meets_guidelines', revision: 0 } };
  await request(driver.token, base + '/inspect', 401);
  await request(other.token, base + '/inspect', 403);
  await request(admin.token, base + '/inspect', 400, { body: { adminId: String(oid()) } });
  await request(admin.token, base + '/decision', 409, publish);
  assert.equal(await ReviewInspection.countDocuments(), 0);
  const view = await request(admin.token, base + '/inspect', 200);
  assert.deepEqual(view, { id, rating: 5, comment: input.body.comment, revision: 0,
    direction: 'driver_to_host', state: 'pending', reportReason: null });
  await request(admin.token, base + '/decision', 400, { body: { ...publish.body, state: 'published' } });
  const published = await request(admin.token, base + '/decision', 200, publish);
  assert.deepEqual(published, { id, revision: 1, state: 'published' });
  await request(admin.token, base + '/decision', 409, publish);
  const summary = { count: 1, average: 5 };
  assert.deepEqual(await request(owner.token, score, 200, { ...get, headers: { Origin: null } }), summary);
  assert.deepEqual(await request(driver.token, score, 200, get), unrated);
  assert.deepEqual(await request(stranger.token, received, 200, get), { items: [], next: null });
  assert.deepEqual(await request(owner.token, received, 200, get), { items: [{ id, rating: 5, revision: 1 }], next: null });
  assert.deepEqual(await request(owner.token, received + '&before=' + id, 200, get), { items: [], next: null });
  console.log('PASS: Admin grant, audited inspection, publication, stale decision denial and private score listing');

  stage = 'report and rating recovery';
  const report = '/reviews/' + id + '/report';
  const reason = { body: { reason: 'privacy', revision: 1 } };
  await request(stranger.token, report, 404, reason);
  await request(driver.token, report, 404, reason);
  assert.deepEqual(await request(owner.token, report, 200, reason), { accepted: true, replayed: false });
  assert.deepEqual(await request(owner.token, report, 200, reason), { accepted: true, replayed: true });
  assert.deepEqual(await request(owner.token, score, 200, get), unrated);
  const hold = await request(admin.token, base + '/inspect', 200);
  assert.equal(hold.state, 'reported');
  assert.equal(hold.reportReason, 'privacy');
  assert.equal(hold.revision, 2);
  await request(admin.token, base + '/decision', 200, { body: { action: 'dismiss', reason: 'no_violation', revision: 2 } });
  assert.deepEqual(await request(owner.token, score, 200, get), summary);
  assert.equal(await ReviewEvent.countDocuments(), 3);
  console.log('PASS: Recipient-only report, replay, temporary exclusion and exact rating recovery');

  stage = 'revocation, per-actor limits and shutdown gate';
  await db.collection('adminSessions').updateOne({ _id: admin.login }, { $set: { revokedAt: new Date() } });
  await request(admin.token, base + '/inspect', 401);
  await db.collection('authSessions').updateOne({ _id: driver.login }, { $set: { revokedAt: new Date() } });
  await request(driver.token, score, 401, get);
  const limited = await account(oid(), 'driver');
  for (let count = 0; count < REVIEW_WRITE_LIMIT; count++) {
    await request(limited.token, '/reviews/invalid/report', 400, reason);
  }
  await request(limited.token, '/reviews/invalid/report', 429, reason);
  await request(owner.token, '/reviews/invalid/report', 400, reason);
  delete process.env.REVIEWS_API_TEST_ENABLED;
  await request(owner.token, score, 404, get);
  assert.equal(await Review.countDocuments(), 2);
  assert.equal(await ReviewEvent.countDocuments(), 3);
  console.log('PASS: Revoked user and admin sessions, isolated write limits and runtime deactivation');
} catch (error) {
  console.error('FAIL: Review HTTP at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  if (oldSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
  else process.env.JWT_ACCESS_SECRET = oldSecret;
  if (oldFlag === undefined) delete process.env.REVIEWS_API_TEST_ENABLED;
  else process.env.REVIEWS_API_TEST_ENABLED = oldFlag;
  try {
    if (server?.listening) {
      const closed = new Promise(resolve => server.close(resolve));
      server.closeAllConnections();
      await closed;
    }
    if (owned) {
      assert.equal(owned.databaseName, name);
      assert.match(name, /^wh_test_reviews_[a-f0-9]{20}$/);
      assert.equal(await owned.dropDatabase(), true);
      console.log('PASS: Temporary review HTTP database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
