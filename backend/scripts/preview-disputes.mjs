import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { basename, resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import express from 'express';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createControlledDisputeApp } from '../src/routes/dispute.routes.js';
import { authenticate, requireVerifiedAccount } from '../src/middleware/auth.middleware.js';
import { localDisputeRequest, disputeApiEnabled } from '../src/utils/disputeApi.js';
import { Dispute, DisputeEvent } from '../src/models/dispute.model.js';
import { DisputeStep, DisputeInspection } from '../src/models/disputeLifecycle.model.js';
import { evidenceModels, DisputeResponse } from '../src/models/disputeEvidence.model.js';
import { createDisputePreviewData } from './disputePreviewData.mjs';

const name = 'wh_test_disputes_' + randomBytes(10).toString('hex');
const directory = resolve(process.argv[2] ?? '.');
const manual = process.argv[3] === '--browser';
let owned, server, origin;
let stage = 'setup';
try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(basename(directory), /^WattHood-Disputes-[a-f0-9-]{36}$/i);
  assert.ok((await stat(resolve(directory, 'index.html'))).isFile());
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI, /^mongodb(\+srv)?:\/\//);
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
  process.env.DISPUTES_API_TEST_ENABLED = process.env.DISPUTES_TEST_ENABLED = 'true';
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI, {
    dbName: name, autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000
  });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_disputes_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  stage = 'synthetic case setup';
  await db.createCollection('testDisputeGuards');
  for (const model of [Dispute, DisputeEvent, DisputeStep, DisputeInspection, ...evidenceModels]) {
    await model.createCollection();
    await model.createIndexes();
  }
  const api = await createControlledDisputeApp();
  const { people, directory: profile } = await createDisputePreviewData(db);
  const sample = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="420" height="200">' +
    '<rect width="420" height="200" fill="#112820"/><rect x="22" y="52" width="376" height="95" rx="10" fill="#adebbd"/>' +
    '<g font-family="sans-serif" font-weight="bold"><text x="26" y="34" fill="#a2e4be" font-size="18">TEST METER</text>' +
    '<text x="38" y="115" font-size="46" fill="#112820">123.500 kWh</text>' +
    '<text x="26" y="178" fill="#a2e4be" font-size="16">SYNTHETIC SAMPLE</text></g></svg>')).png().toBuffer();
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'" });
    if (req.socket.remoteAddress !== '127.0.0.1' || 'http://' + req.headers.host !== origin ||
        (req.headers.origin && req.headers.origin !== origin) || mongoose.connection.db !== db ||
        !disputeApiEnabled(process.env, db.databaseName)) return res.sendStatus(403);
    next();
  });
  // The tab sends a short-lived random handle. Participant JWTs stay on the server.
  app.use(['/preview', '/api'], (req, res, next) => {
    if (!localDisputeRequest(req.socket, req.headers, req.method)) return res.sendStatus(403);
    const person = people.find(p => req.headers.authorization === 'Bearer ' + p.key);
    if (!person) return res.sendStatus(401);
    req.headers.authorization = 'Bearer ' + person.token;
    res.locals.person = person;
    next();
  });
  app.get('/preview/me', authenticate, requireVerifiedAccount, async (req, res) => {
    if (req.auth.userId !== String(res.locals.person.userId) || req.originalUrl.includes('?')) return res.sendStatus(403);
    res.json({ success: true, data: await profile(res.locals.person) });
  });
  app.get('/preview/sample', authenticate, requireVerifiedAccount, (_req, res) => {
    res.json({ success: true, data: { contentType: 'image/png', base64: sample.toString('base64') } });
  });
  app.use('/api/v1/admin', (_req, res) => res.sendStatus(404));
  app.use(express.static(directory, { etag: false, lastModified: false, cacheControl: false }));
  app.use(api);
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(500).json({ success: false });
  });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  async function request(person, path, body, expected = 200) {
    const response = await fetch(origin + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(45000),
      headers: { Authorization: 'Bearer ' + person.key, Origin: origin, 'X-WattHood-Dispute': '1',
        ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined
    });
    assert.equal(response.status, expected);
    assert.match(response.headers.get('cache-control'), /no-store/);
    if (expected === 200) return (await response.json()).data;
  }
  stage = 'protected participant directory';
  assert.equal((await fetch(origin + '/')).status, 200);
  await request({ key: 'invalid' }, '/preview/me', undefined, 401);
  for (const p of people) {
    const data = await request(p, '/preview/me');
    assert.equal(data.role, p.role);
    assert.equal(data.cases.length, 4);
    const invitation = data.cases.find(row => row.status === 'invited');
    assert.equal(invitation.id, p.invitation);
    assert.deepEqual(Object.keys(invitation).sort(), ['bookingId','id','sent','status']);
    assert.doesNotMatch(JSON.stringify(data), /description|private|finding|userId|accessToken|reporterId/i);
    await request(p, '/api/v1/admin/disputes/' + p.primary, undefined, 404);
    await request(p, '/api/v1/disputes/' + p.invitation, undefined, 404);
    const closed = data.cases.find(row => row.status === 'resolved');
    assert.equal((await request(p, '/api/v1/disputes/' + closed.id)).outcome, 'upheld');
    assert.equal((await request(p, '/api/v1/disputes/' + closed.id + '/response-window')).remaining, 0);
  }
  console.log('PASS: Separate participant directories, private invitations and resolved outcomes');
  async function complete() {
    let ready = true;
    for (const p of people) {
      const rows = await DisputeResponse.find({ actorId: p.userId, caseId: p.invitation, side: 'respondent' })
        .select('+imageHash').lean();
      if (!rows.some(row => row.imageHash)) {
        ready = false;
        console.log('PENDING: As ' + p.role + ', open Response requested, enter text, use the sample and send.');
      }
    }
    return ready;
  }
  stage = 'participant responses';
  if (manual) {
    console.log('Private local links expire in about 15 minutes. Open each in a separate tab.');
    for (const p of people) console.log(p.role + '  ' + origin + '/#' + p.key);
    console.log('In BOTH tabs select Response requested, add text, click Use sample, then Send response.');
    console.log('Wait for both receipts. Press Enter to check or Q to cancel. Use synthetic material only.');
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
      const profileData = await request(p, '/preview/me');
      const path = '/api/v1/bookings/' + profileData.bookings[0].id + '/disputes';
      const input = { requestId: randomBytes(16).toString('hex'), category: 'conduct', description: 'Synthetic test report' };
      const opened = await request(p, path, input);
      assert.equal((await request(p, path, input)).replayed, true);
      const other = people.find(user => user !== p);
      assert.ok(!(await request(other, '/preview/me')).cases.some(row => row.id === opened.id));
      const base = '/api/v1/disputes/' + p.invitation;
      const window = await request(p, base + '/response-window');
      const body = { requestId: randomBytes(16).toString('hex'), text: 'Synthetic response', revision: window.revision,
        image: await request(p, '/preview/sample') };
      const receipt = await request(p, base + '/responses', body);
      assert.equal(receipt.hasImage, true);
      assert.equal((await request(p, base + '/responses', body)).replayed, true);
      const refreshed = await request(p, '/preview/me');
      assert.ok(refreshed.cases.some(row => row.id === opened.id && row.status === 'opened'));
      assert.equal(refreshed.cases.find(row => row.id === p.invitation).sent, 1);
      assert.equal((await request(p, base + '/response-window')).remaining, 4);
    }
    assert.ok(await complete());
    console.log('PASS: Private reports, response replay, sample image, quota and refresh recovery');
  }
  if (manual && !process.exitCode) console.log('PASS: Both invited participants submitted image responses');
} catch (error) {
  console.error('FAIL: Dispute preview at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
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
      assert.match(name, /^wh_test_disputes_[a-f0-9]{20}$/);
      assert.equal(await owned.dropDatabase(), true);
      console.log('PASS: Temporary dispute preview database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
