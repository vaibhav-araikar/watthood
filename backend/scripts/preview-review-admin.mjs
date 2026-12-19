import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { basename, resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import express from 'express';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { authenticateAdmin } from '../src/middleware/adminAuth.middleware.js';
import { createControlledReviewApp } from '../src/routes/review.routes.js';
import { reviewApiEnabled, localReviewRequest, safeReviewError } from '../src/utils/reviewApi.js';
import { listTestReviewQueue } from '../src/services/reviewQueue.service.js';
import { getTestRating } from '../src/services/reviewModeration.service.js';
import { summarizeRatings } from '../src/utils/reviewModeration.js';
import Review from '../src/models/sessionReview.model.js';
import { ReviewEvent, ReviewInspection } from '../src/models/reviewModeration.model.js';
import { seedReviewDesk } from './reviewAdminFixture.mjs';

const name = 'wh_test_reviews_' + randomBytes(10).toString('hex');
const root = resolve(process.argv[2] ?? '.');
const manual = process.argv[3] === '--browser';
let stage = 'test setup', owned, server, origin;
try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(basename(root), /^WattHood-ReviewAdmin-[a-f0-9-]{36}$/i);
  assert.ok((await stat(resolve(root, 'index.html'))).isFile());
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI, /^mongodb(\+srv)?:\/\//);
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI, {
    dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000
  });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_reviews_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  process.env.REVIEWS_API_TEST_ENABLED = 'true';
  stage = 'moderation fixture';
  const { moderatorAccount: admin, denied, recipients } = await seedReviewDesk();
  const api = await createControlledReviewApp();
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'" });
    if (!reviewApiEnabled(process.env, db.databaseName) || db !== mongoose.connection.db ||
        req.socket.remoteAddress !== '127.0.0.1' || 'http://' + req.headers.host !== origin ||
        (req.headers.origin && req.headers.origin !== origin)) return res.sendStatus(403);
    next();
  });
  app.use('/api', rateLimit({ limit: 120, windowMs: 60000, standardHeaders: 'draft-7', legacyHeaders: false }));
  app.use('/api', (req, res, next) => {
    if (!localReviewRequest(req.socket, req.headers, req.method)) return res.sendStatus(403);
    const account = [admin, denied].find(a => req.headers.authorization === 'Bearer ' + a.key);
    if (!account) return res.sendStatus(401);
    req.headers.authorization = 'Bearer ' + account.token;
    next();
  });
  const base = '/api/v1/admin/reviews';
  app.get(base + '/queue', authenticateAdmin, async (req, res) => {
    if (req.method !== 'GET' || Object.keys(req.query).length) return res.sendStatus(400);
    res.json({ success: true, data: await listTestReviewQueue(req.adminAuth) });
  });
  app.use(express.static(root, { cacheControl: false, etag: false, lastModified: false }));
  app.use(api);
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const result = safeReviewError(error);
    res.status(result.status).json(result.body);
  });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  async function request(path, body, expected = 200, key = admin.key, source = origin) {
    const response = await fetch(origin + base + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'X-WattHood-Review': '1', Origin: source, Authorization: 'Bearer ' + key,
        ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(response.status, expected);
    if (expected !== 200) { await response.text(); return; }
    const data = await response.json();
    assert.equal(data.success, true);
    return data.data;
  }
  const queue = async () => (await request('/queue')).items;
  stage = 'queue authorization';
  assert.equal((await fetch(origin + '/')).status, 200);
  await request('/queue', null, 401, 'unknown');
  await request('/queue', null, 403, denied.key);
  await request('/queue', null, 403, admin.key, 'https://example.invalid');
  await request('/queue?include=comments', null, 400);
  const original = await Review.find().select('+comment').sort({ _id: 1 }).lean();
  const start = await queue();
  assert.equal(start.length, 9);
  assert.equal(start.filter(r => r.state === 'pending').length, 3);
  assert.equal(start.filter(r => r.state === 'reported').length, 2);
  for (const row of start) {
    assert.deepEqual(Object.keys(row).sort(), ['createdAt','direction','history','id','rating','revision','state']);
    for (const event of row.history) assert.deepEqual(Object.keys(event).sort(), ['action','createdAt','reason','revision','state']);
  }
  assert.equal(await ReviewInspection.countDocuments(), 0);
  console.log('PASS: Protected queue, effective states, no private comments or identities in listings');
  async function balances(rows) {
    for (const [direction, account] of Object.entries(recipients)) {
      const visible = rows.filter(row => row.direction === direction && row.state === 'published');
      const total = visible.reduce((sum, row) => sum + row.rating, 0);
      assert.deepEqual(await getTestRating(account, direction), summarizeRatings(visible.length, total));
    }
  }
  await balances(start);
  async function confirm() {
    const changes = await ReviewEvent.find({ actorId: admin.adminId, loginId: admin.login }).lean();
    for (const event of changes) {
      assert.ok(await ReviewInspection.exists({ reviewId: event.reviewId, actorId: admin.adminId,
        loginId: admin.login, revision: event.revision - 1 }));
    }
    const pending = changes.some(event => event.previous === 'pending');
    const reported = changes.some(event => event.previous === 'reported');
    if (!pending || !reported) {
      if (!pending) console.log('PENDING: Publish or reject one pending review.');
      if (!reported) console.log('PENDING: Dismiss a report or remove one reported review.');
      return false;
    }
    const current = await queue();
    assert.equal(current.length, start.length);
    await balances(current);
    assert.deepEqual(await Review.find().select('+comment').sort({ _id: 1 }).lean(), original);
    return true;
  }
  if (manual) {
    stage = 'browser decisions';
    console.log('Open this temporary admin link privately. It expires in about 30 minutes.');
    console.log('admin  ' + origin + '/#' + admin.key);
    console.log('Decide one pending and one reported review. Press Enter to verify or Q to cancel.');
    const rl = createInterface({ input: process.stdin, output: process.stdout, crlfDelay: Infinity });
    let complete = false;
    rl.on('SIGINT', () => rl.close());
    try {
      for await (const line of rl) {
        if (line.trim().toLowerCase() === 'q') break;
        if (!line.trim() && await confirm()) { complete = true; break; }
      }
    } finally { rl.close(); }
    if (!complete) process.exitCode = 2;
  } else {
    stage = 'moderation workflow';
    const pending = start.filter(r => r.state === 'pending');
    const reports = start.filter(r => r.state === 'reported');
    const route = row => '/' + row.id + '/decision';
    const inspect = row => request('/' + row.id + '/inspect', {});
    await request(route(pending[0]), { action: 'publish', reason: 'meets_guidelines', revision: 0 }, 409);
    async function act(row, action, reason, state) {
      stage = 'action ' + action;
      const details = await inspect(row);
      assert.equal(details.revision, row.revision);
      assert.equal(details.state, row.state);
      assert.ok(details.comment);
      const body = { action, reason, revision: row.revision };
      const result = await request(route(row), body);
      assert.deepEqual(result, { id: row.id, revision: row.revision + 1, state });
      const rows = await queue();
      const changed = rows.find(r => r.id === row.id);
      assert.equal(changed.state, state);
      assert.equal(changed.history[0].action, action);
      assert.equal(changed.history[0].reason, reason);
      await balances(rows);
      return changed;
    }
    const published = await act(pending[0], 'publish', 'meets_guidelines', 'published');
    await request(route(pending[0]), { action: 'reject', reason: 'spam', revision: 0 }, 409);
    await act(pending[1], 'reject', 'unrelated', 'rejected');
    await act(reports[0], 'dismiss', 'no_violation', 'published');
    const removed = await act(reports[1], 'remove', 'spam', 'removed');
    await act(removed, 'restore', 'decision_reversed', 'published');
    await act(published, 'remove', 'privacy', 'removed');
    assert.equal(await ReviewEvent.countDocuments({ actorId: admin.adminId }), 6);
    assert.ok(await confirm());
    stage = 'permission revocation';
    await db.collection('testReviewGrants').updateOne({ _id: admin.adminId }, { $set: { enabled: false } });
    await request('/queue', null, 403);
    await request('/' + pending[2].id + '/inspect', {}, 403);
    console.log('PASS: All decision types, stale revision denial, rating reconciliation and revoked access');
  }
  if (!process.exitCode) console.log('PASS: Audited pending and reported decisions with original submissions preserved');
} catch (error) {
  console.error('FAIL: Review dashboard at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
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
      console.log('PASS: Temporary review dashboard database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
