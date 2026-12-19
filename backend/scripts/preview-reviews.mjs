import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { basename, resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import express from 'express';
import mongoose from 'mongoose';
import { createControlledReviewApp } from '../src/routes/review.routes.js';
import { authenticate, requireVerifiedAccount } from '../src/middleware/auth.middleware.js';
import { localReviewRequest, reviewApiEnabled } from '../src/utils/reviewApi.js';
import Review from '../src/models/sessionReview.model.js';
import { createReviewPreviewData } from './reviewPreviewData.mjs';

const name = 'wh_test_reviews_' + randomBytes(10).toString('hex');
const directory = resolve(process.argv[2] ?? '.');
const manual = process.argv[3] === '--browser';
let owned, server, origin;
let stage = 'preview setup';
try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(basename(directory), /^WattHood-Reviews-[a-f0-9-]{36}$/i);
  assert.ok((await stat(resolve(directory, 'index.html'))).isFile());
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI, /^mongodb(\+srv)?:\/\//);
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
  process.env.REVIEWS_API_TEST_ENABLED = 'true';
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
  stage = 'synthetic review history';
  const { people, profile, sessionId } = await createReviewPreviewData();
  const api = await createControlledReviewApp();
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'" });
    if (req.socket.remoteAddress !== '127.0.0.1' || 'http://' + req.headers.host !== origin ||
        (req.headers.origin && req.headers.origin !== origin) || !reviewApiEnabled(process.env, db.databaseName)) {
      return res.sendStatus(403);
    }
    next();
  });
  // Browser handles are local to this process. JWTs never go into URLs or browser storage.
  app.use(['/preview', '/api'], (req, res, next) => {
    if (!localReviewRequest(req.socket, req.headers, req.method)) return res.sendStatus(403);
    const person = people.find(p => req.headers.authorization === 'Bearer ' + p.key);
    if (!person) return res.sendStatus(401);
    req.headers.authorization = 'Bearer ' + person.token;
    res.locals.person = person;
    next();
  });
  app.get('/preview/me', authenticate, requireVerifiedAccount, async (req, res) => {
    if (req.auth.userId !== String(res.locals.person.userId)) return res.sendStatus(403);
    res.json({ success: true, data: await profile(res.locals.person) });
  });
  app.use('/api/v1/admin', (_req, res) => res.sendStatus(404));
  app.use(express.static(directory, { etag: false, lastModified: false, cacheControl: false }));
  app.use(api);
  app.use((_error, _req, res, next) => {
    if (res.headersSent) return next(_error);
    res.status(500).json({ success: false });
  });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  async function request(person, path, body) {
    const response = await fetch(origin + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + person.key, Origin: origin, 'X-WattHood-Review': '1',
        ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    assert.equal(response.status, 200);
    return (await response.json()).data;
  }
  stage = 'private preview checks';
  assert.equal((await fetch(origin + '/')).status, 200);
  assert.equal((await fetch(origin + '/preview/me', { headers: { 'X-WattHood-Review': '1' } })).status, 401);
  const direction = p => p.role === 'driver' ? 'host_to_driver' : 'driver_to_host';
  for (const p of people) {
    const data = await request(p, '/preview/me');
    assert.equal(data.role, p.role);
    assert.equal(data.sessions[0].rating, null);
    assert.equal(data.sessions.length, 5);
    assert.deepEqual(await request(p, '/api/v1/reviews/rating?direction=' + direction(p)),
      { count: 4, average: p.role === 'driver' ? 4.5 : 4.8 });
  }
  console.log('PASS: Protected preview and independent driver and host scores');
  async function complete() {
    const rows = await Review.find({ sessionId }).lean();
    if (rows.length < 2 && manual) {
      for (const p of people) if (!rows.some(r => String(r.authorId) === String(p.userId))) {
        console.log('PENDING: Submit a Cedar Court review as ' + p.role + ' and wait for confirmation.');
      }
      return false;
    }
    assert.equal(rows.length, 2);
    for (const p of people) {
      const own = rows.find(row => String(row.authorId) === String(p.userId));
      assert.equal(own.status, 'pending');
      assert.equal(own.direction, p.role === 'driver' ? 'driver_to_host' : 'host_to_driver');
      const latest = (await profile(p)).sessions[0];
      assert.equal(latest.rating, own.rating);
      assert.equal(latest.state, 'pending');
    }
    return true;
  }
  stage = 'reciprocal review submissions';
  if (manual) {
    console.log('Local preview links expire in about 15 minutes. Keep each complete link private.');
    for (const p of people) console.log(p.role + '  ' + origin + '/#' + p.key);
    console.log('Open each link in a separate tab. Submit a review on both tabs. Press Enter to check or Q to cancel.');
    const rl = createInterface({ input: process.stdin, output: process.stdout, crlfDelay: Infinity });
    let done = false;
    rl.on('SIGINT', () => rl.close());
    try {
      for await (const line of rl) {
        if (line.trim().toLowerCase() === 'q') break;
        if (!line.trim() && await complete()) { done = true; break; }
      }
    } finally { rl.close(); }
    if (!done) process.exitCode = 2;
  } else {
    for (const p of people) {
      const path = '/api/v1/charging-sessions/' + sessionId + '/reviews';
      const body = { rating: p.role === 'driver' ? 4 : 5, comment: 'Test only' };
      assert.equal((await request(p, path, body)).replayed, false);
      assert.equal((await request(p, path, body)).replayed, true);
      assert.equal((await request(p, '/preview/me')).sessions[0].rating, body.rating);
    }
    assert.ok(await complete());
    stage = 'reported score';
    const [driver] = people;
    const list = '/api/v1/reviews/received?direction=host_to_driver';
    const page = await request(driver, list);
    const row = page.items[0];
    assert.equal(page.items.length, 4);
    assert.equal((await request(driver, '/api/v1/reviews/' + row.id + '/report',
      { reason: 'unrelated', revision: row.revision })).accepted, true);
    assert.equal((await request(driver, list)).items.length, 3);
    assert.equal((await request(driver, '/api/v1/reviews/rating?direction=host_to_driver')).count, 3);
    console.log('PASS: Reported score removed from history and rating count');
  }
  if (!process.exitCode) console.log('PASS: Two independent pending reviews and restored submission state');
} catch (error) {
  console.error('FAIL: Review preview at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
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
      console.log('PASS: Temporary review preview database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
