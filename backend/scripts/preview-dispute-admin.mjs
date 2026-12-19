import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { basename, resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import mongoose from 'mongoose';
import { createControlledDisputeApp } from '../src/routes/dispute.routes.js';
import { authenticateAdmin } from '../src/middleware/adminAuth.middleware.js';
import { localDisputeRequest, disputeApiEnabled, disputeError } from '../src/utils/disputeApi.js';
import { Dispute, DisputeEvent } from '../src/models/dispute.model.js';
import { DisputeStep, DisputeInspection } from '../src/models/disputeLifecycle.model.js';
import { evidenceModels, DisputeEvidenceAccess, DisputeInvitation } from '../src/models/disputeEvidence.model.js';
import { getTestDisputeQueue } from '../src/services/disputeQueue.service.js';
import { submitTestResponse } from '../src/services/disputeLifecycle.service.js';
import { seedDisputeDesk } from './disputeAdminFixture.mjs';

const name = 'wh_test_disputes_' + randomBytes(10).toString('hex');
const directory = resolve(process.argv[2] ?? '.');
const manual = process.argv[3] === '--browser';
let owned, server, origin;
let stage = 'setup';
const key = () => randomBytes(16).toString('hex');
try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(basename(directory), /^WattHood-DisputeAdmin-[a-f0-9-]{36}$/i);
  assert.ok((await stat(resolve(directory, 'index.html'))).isFile());
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI, /^mongodb(\+srv)?:\/\//);
  process.env.DISPUTES_API_TEST_ENABLED = process.env.DISPUTES_TEST_ENABLED = 'true';
  process.env.DISPUTE_DESK_TEST_ENABLED = 'true';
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
  const { investigator, supervisor, denied, meter, billing, safety, photo, owner } = await seedDisputeDesk(db);
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.enable('strict routing');
  app.enable('case sensitive routing');
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'" });
    if (req.socket.remoteAddress !== '127.0.0.1' || 'http://' + req.headers.host !== origin ||
        (req.headers.origin && req.headers.origin !== origin) || mongoose.connection.db !== db ||
        process.env.DISPUTE_DESK_TEST_ENABLED !== 'true' || !disputeApiEnabled(process.env, db.databaseName)) {
      return res.sendStatus(403);
    }
    next();
  });
  const base = '/api/v1/admin/disputes';
  app.use('/api', rateLimit({ limit: 150, windowMs: 60000, standardHeaders: 'draft-7', legacyHeaders: false }));
  app.use('/api', (req, res, next) => {
    if (!req.originalUrl.startsWith(base + '/')) return res.sendStatus(404);
    if (!localDisputeRequest(req.socket, req.headers, req.method)) return res.sendStatus(403);
    const person = [investigator, supervisor, denied].find(p => req.headers.authorization === 'Bearer ' + p.key);
    if (!person) return res.sendStatus(401);
    req.headers.authorization = 'Bearer ' + person.token;
    next();
  });
  app.get(base + '/queue', authenticateAdmin, async (req, res) => {
    if (req.method !== 'GET' || req.originalUrl.includes('?') || req.headers['transfer-encoding'] ||
        Number(req.headers['content-length'] ?? 0)) return res.sendStatus(400);
    res.json({ success: true, data: await getTestDisputeQueue(req.adminAuth) });
  });
  app.use(express.static(directory, { etag: false, lastModified: false, cacheControl: false }));
  app.use(api);
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const result = disputeError(error);
    res.status(result.status).json(result.body);
  });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  async function request(person, path, body, expected = 200, source = origin) {
    const response = await fetch(origin + base + '/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(45000),
      headers: { Authorization: 'Bearer ' + person.key, Origin: source, 'X-WattHood-Dispute': '1',
        ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined
    });
    assert.equal(response.status, expected);
    assert.match(response.headers.get('cache-control'), /no-store/);
    if (expected !== 200) { await response.text(); return; }
    const result = await response.json();
    assert.equal(result.success, true);
    return result.data;
  }
  stage = 'queue and grant checks';
  assert.equal((await fetch(origin + '/')).status, 200);
  await request({ key: 'unknown' }, 'queue', null, 401);
  await request(denied, 'queue', null, 403);
  await request(investigator, 'queue', null, 403, 'https://example.invalid');
  await request(supervisor, 'queue?details=1', null, 400);
  const queue = await request(investigator, 'queue');
  assert.equal(queue.items.length, 5);
  assert.equal(queue.canAssign, false);
  assert.equal(queue.targets.length, 0);
  assert.equal((await request(supervisor, 'queue')).targets.length, 2);
  for (const row of queue.items) {
    assert.deepEqual(Object.keys(row).sort(), ['category','createdAt','history','id','kind','outcome','owner','revision','status']);
    for (const event of row.history) assert.deepEqual(Object.keys(event).sort(), ['action','actor','at','revision','target']);
  }
  assert.doesNotMatch(JSON.stringify(queue), /123.500|Private fixture|email|loginId|description|finding|requestId|token|imageHash/i);
  assert.equal(await DisputeEvidenceAccess.countDocuments(), 0);
  console.log('PASS: Authenticated queue, separate assignment privileges and private audit projection');

  async function complete() {
    const item = (await getTestDisputeQueue(investigator.auth)).items.find(row => row.id === meter);
    if (item.status !== 'resolved') {
      console.log('PENDING: Resolve Meter reading. Inspect the case and open every response first.');
      return false;
    }
    assert.ok(await DisputeEvidenceAccess.exists({ caseId: meter, responseId: photo.id, revision: item.revision - 1 }));
    assert.equal(item.history.filter(e => e.action === 'resolve').length, 1);
    assert.equal(item.history.at(-1).action, 'resolve');
    return true;
  }
  if (manual) {
    stage = 'manual meter case';
    console.log('Private local links expire in about 30 minutes. Use separate tabs.');
    for (const p of [investigator, supervisor]) console.log(p.alias + '  ' + origin + '/#' + p.key);
    console.log('Investigator: Meter reading > Claim case > Start investigation > Inspect case.');
    console.log('Open the response, choose an outcome, enter a synthetic finding and confirm resolution.');
    console.log('Optional: As Supervisor assign Charger access to Investigator. Press Enter to check or Q to cancel.');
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
    else console.log('PASS: Meter case resolved with an audited evidence inspection');
  } else {
    const act = (agent, id, action, revision, extra = {}, code = 200) =>
      request(agent, id + '/actions', { action, revision, requestId: key(), ...extra }, code);
    const rev = { revision: 3 };
    const assign = { assigneeId: String(supervisor.adminId) };
    stage = 'ownership and assignment';
    await act(investigator, billing, 'assign', 3, assign, 403);
    await request(investigator, billing + '/inspect', rev);
    await act(supervisor, billing, 'assign', 3, assign);
    await act(supervisor, billing, 'investigate', 4);
    await request(investigator, billing + '/inspect', { revision: 5 }, 403);
    await request(supervisor, billing + '/responses/list', { revision: 5 }, 409);
    await act(investigator, safety, 'claim', 1);
    await act(investigator, safety, 'investigate', 2);
    await request(investigator, safety + '/inspect', rev);
    await request(investigator, safety + '/invite', rev, 404);
    console.log('PASS: Supervisor handoff, prior investigator denial and one-sided safety reports');
    stage = 'meter case';
    await act(investigator, meter, 'claim', 1);
    await act(supervisor, meter, 'claim', 1, {}, 409);
    await act(investigator, meter, 'investigate', 2);
    const run = (path, body = rev, code = 200) => request(investigator, meter + '/' + path, body, code);
    await run('responses/list', rev, 409);
    await run('inspect');
    await request(supervisor, meter + '/inspect', rev, 403);
    assert.equal((await run('invite')).replayed, false);
    assert.equal((await run('invite')).replayed, true);
    assert.equal(await DisputeInvitation.countDocuments({ caseId: meter }), 1);
    assert.equal((await run('responses/list')).length, 1);
    const decision = { action: 'resolve', ...rev, requestId: key(), outcome: 'upheld', finding: 'Private fixture decision' };
    await run('actions', decision, 409);
    const picture = await run('responses/' + photo.id + '/inspect');
    assert.equal(picture.image.contentType, 'image/jpeg');
    assert.equal(Buffer.from(picture.image.base64, 'base64').readUInt16BE(0), 0xffd8);
    const reply = await submitTestResponse(owner, meter, { ...rev, text: 'Private late evidence', requestId: key() });
    await run('actions', decision, 409);
    await run('responses/' + reply.id + '/inspect');
    assert.equal((await run('actions', decision)).replayed, false);
    assert.equal((await run('actions', decision)).replayed, true);
    assert.ok(await complete());
    const history = (await request(investigator, 'queue')).items.find(row => row.id === meter).history;
    assert.deepEqual(history.map(e => e.action), ['opened','respond','claim','investigate','inspect','invite','read','respond','read','resolve']);
    assert.doesNotMatch(JSON.stringify(history), /Private|123.500/);
    console.log('PASS: Invite replay, private JPEG, late submission block, single resolution and audit order');
    stage = 'runtime revocation';
    await db.collection('testDisputeGrants').updateOne({ _id: supervisor.adminId }, { $set: { enabled: false } });
    await request(supervisor, 'queue', null, 403);
    await db.collection('adminSessions').updateOne({ _id: investigator.login }, { $set: { revokedAt: new Date() } });
    await request(investigator, 'queue', null, 401);
    delete process.env.DISPUTE_DESK_TEST_ENABLED;
    await assert.rejects(getTestDisputeQueue(supervisor.auth), e => e.status === 503);
    await request(supervisor, 'queue', null, 403);
    console.log('PASS: Grant and login revocation and runtime deactivation');
  }
} catch (error) {
  console.error('FAIL: Dispute admin preview at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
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
      console.log('PASS: Temporary dispute admin preview database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
