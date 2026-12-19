import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { createReviewPreviewData } from './reviewPreviewData.mjs';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { buildSessionReview } from '../src/utils/sessionReview.js';
import { createControlledReviewApp } from '../src/routes/review.routes.js';
import { listTestReviewQueue } from '../src/services/reviewQueue.service.js';
import { newAdminToken, hashAdminToken } from '../src/utils/adminSecurity.js';
import Review from '../src/models/sessionReview.model.js';
import { ReviewEvent, ReviewInspection } from '../src/models/reviewModeration.model.js';
import { reviewPayload, validReceipt, parsePage, parseRating, reportPayload }
  from '../../frontend/src/pages/reviews/reviewView.js';
import { parseQueue, filterRows, readComment, decision, checkReceipt }
  from '../../admin/src/reviews/reviewDesk.js';

const name = 'wh_test_reviews_' + randomBytes(10).toString('hex');
const oid = () => new mongoose.Types.ObjectId();
const privateText = 'Private test comment <b>example</b>';
let owned, server, origin;
let stage = 'isolated database';
async function request(actor, path, body, expected = [200]) {
  const post = body !== undefined;
  const response = await fetch(origin + '/api/v1' + path, {
    method: post ? 'POST' : 'GET', signal: AbortSignal.timeout(30000), redirect: 'error',
    headers: { Origin: origin, Authorization: 'Bearer ' + actor.token, 'X-WattHood-Review': '1',
      ...(post ? { 'Content-Type': 'application/json' } : {}) },
    body: post ? JSON.stringify(body) : undefined
  });
  assert.ok(expected.includes(response.status));
  assert.match(response.headers.get('cache-control'), /no-store/);
  const result = await response.json();
  assert.equal(result.success, response.status === 200);
  assert.deepEqual(Object.keys(result).sort(), result.success ? ['data', 'success'] : ['message', 'success']);
  if (!path.endsWith('/inspect') || !result.success) assert.ok(!JSON.stringify(result).includes(privateText));
  return result.data;
}

async function moderator(db) {
  const adminId = oid(), login = oid(), token = newAdminToken();
  const role = 'operations_admin';
  await db.collection('admins').insertOne({ _id: adminId, role, status: 'active',
    email: String(adminId) + '@example.test', name: 'Synthetic reviewer' });
  await db.collection('adminSessions').insertOne({ _id: login, adminId, tokenHash: hashAdminToken(token),
    expiresAt: new Date(Date.now() + 1800000), revokedAt: null });
  await db.collection('testReviewGrants').insertOne({ _id: adminId, role, permission: 'reviews:moderate', enabled: true });
  return { token, adminId, login, auth: { admin: { id: String(adminId) }, sessionId: String(login) } };
}

// Together with the four existing scores this fills exactly one received page.
// One more publication must create a second page with no overlap.
async function seedBoundary(db, driver, host) {
  const site = await db.collection('hosts').findOne({ userId: host.userId });
  const records = Array.from({ length: 16 }, () => {
    const item = sessionReviewFixture();
    item.host = site;
    item.charger.hostId = site._id;
    for (const row of [item.booking, item.session]) {
      row.driverId = driver.userId;
      row.hostId = site._id;
    }
    for (const reading of [item.initial, item.final]) {
      reading.verifiedBy = driver.userId;
      reading.submittedBy = host.userId;
    }
    return buildSessionReview(driver.userId, item, reviewPayload(3, ''), new Date());
  });
  const rows = await Review.create(records);
  const actorId = oid(), loginId = oid();
  await ReviewEvent.create(rows.map(row => ({ reviewId: row._id, actorId, loginId, actorType: 'admin',
    action: 'publish', reason: 'meets_guidelines', revision: 1, previous: 'pending', state: 'published' })));
}

try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI, /^mongodb(\+srv)?:\/\//);
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
  delete process.env.REVIEWS_API_TEST_ENABLED;
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI, {
    dbName: name, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000
  });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_reviews_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  await assert.rejects(listTestReviewQueue({}), { status: 503 });
  process.env.REVIEWS_API_TEST_ENABLED = 'true';
  stage = 'two participant accounts and two moderator logins';
  const { people: [driver, host], sessionId } = await createReviewPreviewData();
  await seedBoundary(db, driver, host);
  const first = await moderator(db), second = await moderator(db);
  const app = await createControlledReviewApp();
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  const queue = async () => {
    const raw = JSON.parse(JSON.stringify(await listTestReviewQueue(first.auth)));
    const rows = parseQueue(raw);
    assert.deepEqual(raw.items, rows.slice().sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)));
    return rows;
  };
  const ledger = async () => {
    const snapshot = {};
    for (const key of ['chargingSessions', 'bookings', 'meterReadings', 'chargers']) {
      snapshot[key] = await db.collection(key).find().sort({ _id: 1 }).toArray();
    }
    return snapshot;
  };
  const original = await ledger();
  const received = async (actor, direction, count, average) => {
    const score = await request(actor, '/reviews/rating?direction=' + direction);
    assert.deepEqual(score, parseRating(score));
    assert.deepEqual(score, { count, average });
    const result = [];
    let before = null;
    do {
      const url = '/reviews/received?direction=' + direction + (before ? '&before=' + before : '');
      const page = await request(actor, url);
      assert.deepEqual(page, parsePage(page, before));
      assert.equal(page.items.length, Math.min(20, count - result.length));
      result.push(...page.items);
      assert.equal(!!page.next, result.length < count);
      before = page.next;
    } while (before);
    assert.equal(new Set(result.map(r => r.id)).size, count);
    return result;
  };
  const toHost = 'driver_to_host', toDriver = 'host_to_driver';
  stage = 'baseline and participant submissions';
  const before = await received(host, toHost, 20, 3.4);
  const reverse = await received(driver, toDriver, 4, 4.5);
  const submit = '/charging-sessions/' + sessionId + '/reviews';
  const body = reviewPayload(1, privateText);
  const receipt = await request(driver, submit, body);
  const other = await request(host, submit, reviewPayload(2, 'Private reverse review'));
  for (const saved of [receipt, other]) {
    assert.ok(validReceipt(saved));
    assert.deepEqual(saved, { id: saved.id, replayed: false, status: 'pending' });
  }
  const { id } = receipt;
  const pending = filterRows(await queue(), 'pending');
  assert.equal(pending.length, 2);
  const row = pending.find(item => item.id === id);
  assert.equal(row.direction, toHost);
  assert.equal(pending.find(item => item.id === other.id).direction, toDriver);
  assert.deepEqual(await received(host, toHost, 20, 3.4), before);
  const reviews = () => Review.find().select('+comment').sort({ _id: 1 }).lean();
  const originals = await reviews();
  assert.equal(originals.length, 26);
  console.log('PASS: Both client submission formats, pending isolation and private queue fields');

  const path = '/admin/reviews/' + id;
  async function inspect(actor, current) {
    const view = await request(actor, path + '/inspect', {});
    assert.equal(readComment(view, current), privateText);
  }
  const decide = (actor, payload, expected) => request(actor, path + '/decision', payload, expected);
  const latest = async () => (await queue()).find(item => item.id === id);
  stage = 'publication and exclusive pagination';
  await inspect(first, row);
  const publish = decision(row, 'publish', 'meets_guidelines');
  await decide(second, publish, [409]);
  checkReceipt(await decide(first, publish), row, 'publish');
  const visible = await received(host, toHost, 21, 3.2);
  assert.deepEqual(visible.slice(1), before);
  assert.deepEqual(visible[0], { id, rating: 1, revision: 1 });
  assert.deepEqual(await received(driver, toDriver, 4, 4.5), reverse);
  console.log('PASS: Login-bound inspection, publication and 20-to-21 pagination without duplicates');

  stage = 'report and competing moderator decisions';
  const report = '/reviews/' + id + '/report';
  const reason = reportPayload(visible[0], 'privacy');
  await request(driver, report, reason, [404]);
  assert.deepEqual(await request(host, report, reason), { accepted: true, replayed: false });
  const held = await latest();
  assert.equal(held.state, 'reported');
  assert.deepEqual(await received(host, toHost, 20, 3.4), before);
  await Promise.all([inspect(first, held), inspect(second, held)]);
  const changes = [decision(held, 'dismiss', 'no_violation'), decision(held, 'remove', 'privacy')];
  const results = await Promise.all([decide(first, changes[0], [200, 409]), decide(second, changes[1], [200, 409])]);
  assert.equal(results.filter(Boolean).length, 1);
  const winner = results.findIndex(Boolean);
  checkReceipt(results[winner], held, changes[winner].action);
  const resolved = await latest();
  assert.equal(resolved.revision, 3);
  assert.equal(resolved.history[0].action, changes[winner].action);
  assert.equal(resolved.state, results[winner].state);
  if (resolved.state === 'removed') {
    assert.deepEqual(await received(host, toHost, 20, 3.4), before);
    await inspect(first, resolved);
    checkReceipt(await decide(first, decision(resolved, 'restore', 'decision_reversed')), resolved, 'restore');
  }
  const final = await latest();
  assert.equal(final.state, 'published');
  assert.deepEqual(await request(host, report, reason), { accepted: true, replayed: true });
  await request(host, report, reportPayload(visible[0], 'spam'), [409]);
  assert.deepEqual(await request(driver, submit, body), { ...receipt, replayed: true });
  assert.deepEqual(await received(host, toHost, 21, 3.2), [{ ...visible[0], revision: final.revision }, ...before]);
  assert.deepEqual(await received(driver, toDriver, 4, 4.5), reverse);
  console.log('PASS: Recipient report, competing moderators, one decision and replay-safe recovery');

  stage = 'permission loss after inspection and audit consistency';
  await inspect(second, final);
  await db.collection('testReviewGrants').updateOne({ _id: second.adminId }, { $set: { enabled: false } });
  await decide(second, decision(final, 'remove', 'spam'), [403]);
  await assert.rejects(listTestReviewQueue(second.auth), { status: 403 });
  assert.deepEqual(await latest(), final);
  const events = await ReviewEvent.find({ reviewId: id }).sort({ revision: 1 }).lean();
  assert.equal(events.length, final.revision);
  assert.equal(String(events[2].actorId), String([first, second][winner].adminId));
  for (const event of events) {
    if (event.actorType === 'recipient') {
      assert.equal(String(event.actorId), String(host.userId));
    } else {
      assert.ok(await ReviewInspection.exists({ actorId: event.actorId, loginId: event.loginId,
        reviewId: id, revision: event.revision - 1 }));
    }
  }
  assert.equal(await ReviewEvent.countDocuments({ reviewId: other.id }), 0);
  assert.deepEqual(await reviews(), originals);
  assert.deepEqual(await ledger(), original);
  delete process.env.REVIEWS_API_TEST_ENABLED;
  await assert.rejects(queue(), { status: 503 });
  await request(host, '/reviews/rating?direction=' + toHost, undefined, [404]);
  console.log('PASS: Grant revocation, audit linkage, unchanged submissions and charging data, runtime shutdown');
} catch (error) {
  console.error('FAIL: Review integration at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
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
      console.log('PASS: Temporary review integration database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
