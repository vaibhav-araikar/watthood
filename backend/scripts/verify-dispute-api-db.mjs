import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { createControlledDisputeApp } from '../src/routes/dispute.routes.js';
import { Dispute, DisputeEvent } from '../src/models/dispute.model.js';
import { DisputeStep, DisputeInspection } from '../src/models/disputeLifecycle.model.js';
import { evidenceModels, DisputeResponse, DisputeEvidenceAccess } from '../src/models/disputeEvidence.model.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { newAdminToken, hashAdminToken } from '../src/utils/adminSecurity.js';
import { jsonLimit, uploadLimit, responseWriteLimit } from '../src/utils/disputeApi.js';

const key = () => randomBytes(16).toString('hex');
const oid = () => new mongoose.Types.ObjectId();
const name = 'wh_test_disputes_' + randomBytes(10).toString('hex');
const old = new Map(['JWT_ACCESS_SECRET','DISPUTES_TEST_ENABLED','DISPUTES_API_TEST_ENABLED']
  .map(k => [k, process.env[k]]));
let owned, server, origin, stage = 'database setup', number = 0;
const keys = (object, fields) => assert.deepEqual(Object.keys(object).sort(), fields.split(' ').sort());

async function request(person, path, expected, body, options = {}) {
  const method = options.method ?? (body === undefined ? 'GET' : 'POST');
  const headers = { 'X-WattHood-Dispute': '1', Origin: origin,
    ...(person ? { Authorization: 'Bearer ' + person.token } : {}),
    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...options.headers };
  for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k];
  const n = ++number;
  const response = await fetch(origin + '/api/v1' + path, {
    method, headers, body: options.raw ?? JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(45000)
  });
  if (response.status !== expected) stage += ' request ' + n + ' expected ' + expected + ', received ' + response.status;
  assert.equal(response.status, expected);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.equal(response.headers.get('etag'), null);
  const result = await response.json();
  if (expected !== 200) {
    keys(result, 'success message');
    assert.equal(result.success, false);
    assert.doesNotMatch(result.message, /@|synthetic|mongodb|SyntaxError|CastError|stack|<|base64/i);
    return;
  }
  keys(result, 'success data');
  assert.equal(result.success, true);
  return result.data;
}

try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
  delete process.env.DISPUTES_TEST_ENABLED;
  delete process.env.DISPUTES_API_TEST_ENABLED;
  await mongoose.connect(uri, { dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_disputes_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  stage = 'test activation and indexes';
  const disabled = () => assert.rejects(createControlledDisputeApp(), error => error.status === 503);
  await disabled();
  process.env.DISPUTES_TEST_ENABLED = 'true';
  await disabled();
  process.env.DISPUTES_API_TEST_ENABLED = 'true';
  await db.createCollection('testDisputeGuards');
  for (const model of [Dispute, DisputeEvent, DisputeStep, DisputeInspection, ...evidenceModels]) {
    await model.createCollection();
    if (model !== DisputeResponse) await model.createIndexes();
  }
  await disabled();
  await DisputeResponse.createIndexes();
  const app = await createControlledDisputeApp();
  const insert = (table, record) => db.collection(table).insertOne(record);
  const expiresAt = new Date(Date.now() + 3600000);
  async function user(userId, role) {
    const login = oid();
    await insert('users', { _id: userId, role, accountStatus: 'active', emailVerifiedAt: new Date(),
      name: 'Synthetic participant', email: userId + '@example.test' });
    await insert('authSessions', { _id: login, userId, expiresAt, revokedAt: null });
    return { login, token: generateAccessToken(userId, true, login), limited: generateAccessToken(userId, false, login) };
  }
  async function adminLogin(adminId) {
    const login = oid(), token = newAdminToken();
    await insert('adminSessions', { _id: login, adminId, expiresAt, revokedAt: null, tokenHash: hashAdminToken(token) });
    return { id: String(adminId), token, login };
  }
  async function admin(role, allowed = true) {
    const id = oid();
    await insert('admins', { _id: id, role, status: 'active', name: 'Synthetic admin', email: id + '@example.test' });
    if (allowed) await insert('testDisputeGrants', { _id: id, enabled: true, permission: 'disputes:manage',
      role, canAssign: role === 'super_admin' });
    return adminLogin(id);
  }
  const { booking, session, host, charger, initial, final } = sessionReviewFixture();
  const tables = [['bookings', booking], ['chargingSessions', session], ['hosts', host], ['chargers', charger],
    ['meterReadings', initial], ['meterReadings', final], ['paymentSettlementJournal', { _id: oid(), marker: 'untouched' }]];
  for (const [table, row] of tables) await insert(table, row);
  const driver = await user(booking.driverId, 'driver'), owner = await user(host.userId, 'verified_host');
  const outsider = await user(oid(), 'driver');
  const first = await admin('support_admin'), second = await admin('operations_admin');
  const supervisor = await admin('super_admin'), denied = await admin('super_admin', false);
  const otherLogin = await adminLogin(new mongoose.Types.ObjectId(first.id));
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  const open = '/bookings/' + booking._id + '/disputes';
  const input = { requestId: key(), category: 'billing', description: 'Synthetic confidential billing issue' };
  stage = 'auth and transport';
  await request(null, open, 401, input);
  await request({ token: driver.limited }, open, 403, input);
  await request(first, open, 401, input);
  await request(outsider, open, 404, input);
  for (const headers of [{ Origin: null }, { Origin: 'http://example.invalid' }, { 'X-WattHood-Dispute': null }]) {
    await request(driver, open, 403, input, { headers });
  }
  await request(driver, open, 415, input, { headers: { 'Content-Type': 'text/plain' } });
  await request(driver, open, 415, input, { headers: { 'Content-Encoding': 'gzip' } });
  await request(driver, open, 413, { text: 'x'.repeat(jsonLimit) });
  await request(driver, open, 400, input, { raw: '{"synthetic":' });
  await request(driver, open, 400, input, { raw: Buffer.from([123,34,255,34,58,49,125]) });
  await request(driver, open, 400, { ...input, reporterId: String(booking.driverId) });
  await request(driver, open + '?role=admin', 400, input);
  assert.equal(await Dispute.countDocuments(), 0);
  console.log('PASS: Test activation, indexes, login scope, origin, JSON and size boundaries');

  stage = 'case opening and privacy';
  const receipts = await Promise.all([request(driver, open, 200, input), request(driver, open, 200, input)]);
  assert.equal(receipts[0].id, receipts[1].id);
  assert.equal(receipts.filter(r => r.replayed).length, 1);
  keys(receipts[0], 'id category kind status createdAt replayed');
  await request(driver, open, 409, { ...input, category: 'meter' });
  const userPath = '/disputes/' + receipts[0].id, base = '/admin' + userPath;
  const window = userPath + '/response-window', submit = userPath + '/responses';
  const actions = base + '/actions', inspect = base + '/inspect', list = base + '/responses/list';
  const view = id => base + '/responses/' + id + '/inspect';
  const command = (action, revision, extra) => ({ action, revision, requestId: key(), ...extra });
  const message = (revision, text) => ({ revision, text, requestId: key() });
  keys(await request(driver, userPath + '/receipt', 200), 'id category kind status createdAt');
  keys(await request(driver, userPath, 200, undefined, { headers: { Origin: null } }), 'id status revision outcome');
  await request(owner, userPath, 404);
  await request(owner, window, 404);
  await request(owner, submit, 404, message(1, 'Synthetic message'));
  await request(outsider, window, 404);
  await request(driver, base, 401);
  await request(denied, base, 403);
  keys(await request(first, base, 200), 'id status revision outcome assignedToMe category kind');
  console.log('PASS: Concurrent intake replay, conflict rejection, reporter privacy and admin grant');

  stage = 'investigation and invitation';
  const claim = command('claim', 1);
  assert.equal((await request(first, actions, 200, claim)).status, 'assigned');
  assert.equal((await request(first, actions, 200, claim)).replayed, true);
  await request(second, actions, 409, command('claim', 1));
  await request(first, actions, 403, command('assign', 2, { assigneeId: second.id }));
  await request(first, actions, 200, command('investigate', 2));
  const rev = { revision: 3 };
  await request(second, inspect, 403, rev);
  await request(first, list, 409, rev);
  await request(first, inspect, 400, { ...rev, actor: first.id });
  const inspected = await request(first, inspect, 200, rev);
  assert.equal(inspected.description, input.description);
  keys(inspected, 'id status revision outcome category description');
  await request(otherLogin, list, 409, rev);
  await request(first, base + '/invite', 400, { ...rev, participantId: String(host.userId) });
  assert.equal((await request(first, base + '/invite', 200, rev)).replayed, false);
  assert.equal((await request(first, base + '/invite', 200, rev)).replayed, true);
  await request(owner, userPath + '/receipt', 404);
  await request(owner, userPath, 404);
  assert.deepEqual(await request(owner, window, 200), { revision: 3, remaining: 5 });
  await request(outsider, window, 404);
  console.log('PASS: Claims, login-bound inspection and restricted counterparty invitation');

  stage = 'private photo response';
  const png = await sharp({ create: { width: 180, height: 120, channels: 3, background: '#38e88a' } })
    .withMetadata().png().toBuffer();
  const response = { ...message(3, 'Synthetic private response'), image: { contentType: 'image/png', base64: png.toString('base64') } };
  await request(driver, submit, 413, { text: 'a'.repeat(uploadLimit) });
  await request(driver, submit, 415, { ...response, image: { ...response.image, contentType: 'image/svg+xml' } });
  await request(driver, submit, 400, { ...response, image: { ...response.image, base64: 'AAAA' } });
  await request(driver, submit, 400, { ...response, image: { ...response.image, filename: 'private.png' } });
  const receipt = await request(owner, submit, 200, response);
  keys(receipt, 'id createdAt hasImage replayed');
  assert.equal(receipt.hasImage, true);
  assert.equal((await request(owner, submit, 200, response)).replayed, true);
  await request(owner, submit, 409, { ...response, text: 'Changed' });
  await request(driver, view(receipt.id), 401, rev);
  await request(second, view(receipt.id), 403, rev);
  await request(first, view(oid()), 404, rev);
  const entries = await request(first, list, 200, rev);
  assert.equal(entries.length, 1);
  keys(entries[0], 'id createdAt side hasImage');
  assert.equal(await DisputeEvidenceAccess.countDocuments(), 0);
  const resolve = revision => command('resolve', revision, { outcome: 'inconclusive', finding: 'Synthetic private decision' });
  await request(first, actions, 409, resolve(3));
  const photo = await request(first, view(receipt.id), 200, rev);
  keys(photo, 'id createdAt hasImage side text image');
  keys(photo.image, 'contentType base64');
  assert.equal(photo.text, response.text);
  assert.equal(photo.image.contentType, 'image/jpeg');
  const meta = await sharp(Buffer.from(photo.image.base64, 'base64')).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.exif, undefined);
  assert.equal(await DisputeEvidenceAccess.countDocuments(), 1);
  console.log('PASS: Upload limits, replay protection, restricted JPEG retrieval and access audit');

  stage = 'late response, handoff and resolution';
  const late = await request(driver, submit, 200, message(3, 'Late synthetic clarification'));
  await request(first, actions, 409, resolve(3));
  await request(supervisor, actions, 200, command('assign', 3, { assigneeId: second.id }));
  await request(owner, window, 404);
  await request(second, actions, 200, command('investigate', 4));
  const current = { revision: 5 };
  await request(first, view(receipt.id), 403, current);
  await request(second, inspect, 200, current);
  await request(second, actions, 409, resolve(5));
  await request(second, view(receipt.id), 200, current);
  await request(second, actions, 409, resolve(5));
  assert.equal((await request(second, view(late.id), 200, current)).image, null);
  const decision = resolve(5);
  const done = await request(second, actions, 200, decision);
  keys(done, 'id status revision outcome replayed');
  assert.equal(done.status, 'resolved');
  assert.equal((await request(second, actions, 200, decision)).replayed, true);
  const result = await request(driver, userPath, 200);
  assert.deepEqual(result, { id: done.id, status: 'resolved', revision: 6, outcome: 'inconclusive' });
  await request(driver, submit, 409, message(6, 'Closed'));
  await request(second, view(receipt.id), 409, current);
  assert.equal(await DisputeResponse.countDocuments(), 2);
  assert.equal(await DisputeStep.countDocuments(), 5);
  console.log('PASS: Late evidence blocks resolution, handoff resets access and decision retry is safe');

  stage = 'reports, limits and revocation';
  const report = await request(owner, open, 200, { ...input, requestId: key(), category: 'safety' });
  const priv = '/admin/disputes/' + report.id;
  await request(first, priv + '/actions', 200, command('claim', 1));
  await request(first, priv + '/actions', 200, command('investigate', 2));
  await request(first, priv + '/inspect', 200, rev);
  await request(first, priv + '/invite', 404, rev);
  await request(driver, '/disputes/' + report.id + '/response-window', 404);
  for (let i = 0; i < responseWriteLimit; i++) await request(outsider, submit, 400, {});
  await request(outsider, submit, 429, {});
  await request(owner, '/disputes/' + report.id + '/responses', 200, message(3, 'Synthetic report response'));
  await db.collection('authSessions').updateOne({ _id: driver.login }, { $set: { revokedAt: new Date() } });
  await request(driver, userPath, 401);
  await db.collection('adminSessions').updateOne({ _id: first.login }, { $set: { revokedAt: new Date() } });
  await request(first, priv, 401);
  await db.collection('testDisputeGrants').updateOne({ _id: new mongoose.Types.ObjectId(second.id) }, { $set: { enabled: false } });
  await request(second, base, 403);
  delete process.env.DISPUTES_API_TEST_ENABLED;
  await request(owner, '/disputes/' + report.id, 404);
  for (const [table, row] of tables) {
    const stored = await db.collection(table).findOne({ _id: row._id });
    // Host eligibility checks take a transactional write lock by incrementing __v.
    if (table === 'hosts') {
      assert.ok(Number.isSafeInteger(stored.__v) && stored.__v > 0);
      delete stored.__v;
    }
    assert.deepEqual(stored, row);
  }
  console.log('PASS: Safety report isolation, account limits, revocation, deactivation and unchanged business data');
} catch (error) {
  console.error('FAIL: Dispute HTTP at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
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
      console.log('PASS: Temporary dispute HTTP database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally {
    for (const [k, v] of old) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await mongoose.disconnect();
  }
}
