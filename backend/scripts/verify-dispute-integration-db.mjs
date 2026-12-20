import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { createDisputePreviewData } from './disputePreviewData.mjs';
import { getTestDisputeQueue } from '../src/services/disputeQueue.service.js';
import { parseDirectory, parseDetail, checkReceipt, photo, availableTopics }
  from '../../frontend/src/pages/disputes/disputeView.js';
import { queueView, allowedActions, parseInspection, responseView, readyToResolve, decisionInput }
  from '../../admin/src/disputes/disputeDesk.js';
import { createControlledDisputeApp } from '../src/routes/dispute.routes.js';
import { Dispute, DisputeEvent } from '../src/models/dispute.model.js';
import { DisputeStep, DisputeInspection } from '../src/models/disputeLifecycle.model.js';
import { evidenceModels, DisputeInvitation, DisputeResponse, DisputeEvidenceAccess } from '../src/models/disputeEvidence.model.js';
import { newAdminToken, hashAdminToken } from '../src/utils/adminSecurity.js';

const key = () => randomBytes(16).toString('hex');
const oid = () => new mongoose.Types.ObjectId();
const name = 'wh_test_disputes_' + randomBytes(10).toString('hex');
const old = new Map(['JWT_ACCESS_SECRET','DISPUTE_DESK_TEST_ENABLED','DISPUTES_TEST_ENABLED','DISPUTES_API_TEST_ENABLED']
  .map(k => [k, process.env[k]]));
let owned, server, origin, stage = 'database setup', number = 0;
const keys = (object, fields) => assert.deepEqual(Object.keys(object).sort(), fields.split(' ').sort());

async function request(person, path, expected, body) {
  const method = body === undefined ? 'GET' : 'POST';
  const headers = { 'X-WattHood-Dispute': '1', Origin: origin,
    ...(person ? { Authorization: 'Bearer ' + person.token } : {}),
    ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) };
  const n = ++number;
  const response = await fetch(origin + '/api/v1' + path, {
    method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(45000)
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
  process.env.DISPUTE_DESK_TEST_ENABLED = 'true';
  const app = await createControlledDisputeApp();
  stage = 'shared synthetic fixture';
  const { people: [driver, host], directory } = await createDisputePreviewData(db);
  const seed = await db.collection('admins').findOne({ role: 'operations_admin' });
  async function desk(alias, id, role) {
    const login = oid(), token = newAdminToken();
    if (alias === 'Supervisor') {
      await db.collection('admins').insertOne({ _id: id, role, status: 'active' });
      await db.collection('testDisputeGrants').insertOne({ _id: id, role, enabled: true,
        permission: 'disputes:manage', canAssign: true });
    }
    await db.collection('testDisputeDesk').insertOne({ _id: id, alias });
    await db.collection('adminSessions').insertOne({ _id: login, adminId: id, tokenHash: hashAdminToken(token),
      revokedAt: null, expiresAt: new Date(Date.now() + 900000) });
    return { token, auth: { admin: { id: String(id) }, sessionId: String(login) } };
  }
  const investigator = await desk('Investigator', seed._id, seed.role);
  const supervisor = await desk('Supervisor', oid(), 'super_admin');
  const tables = ['bookings','chargingSessions','meterReadings','chargers','bookingSlots','invoices','paymentEvents','paymentCheckouts','paymentCaptures','payouts','paymentSettlementJournal','reviews'];
  const bookingId = new mongoose.Types.ObjectId((await directory(driver)).bookings[0].id);
  for (const table of ['reviews', 'paymentSettlementJournal']) {
    await db.collection(table).insertOne({ bookingId, marker: key() });
  }
  async function snapshot() {
    const result = {};
    for (const table of tables) result[table] = await db.collection(table).find().sort({ _id: 1 }).toArray();
    return result;
  }
  const before = await snapshot();
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;

  function privateCheck(data) {
    assert.doesNotMatch(JSON.stringify(data),
      /"(?:description|finding|text|image|base64|requestId|actorId|participantId|reporterId|loginId|email|token|contentHash)"\s*:|confidential/i);
  }
  async function home(person) {
    const data = await directory(person);
    privateCheck(data);
    const view = parseDirectory(data);
    assert.deepEqual(view, data);
    return view;
  }
  stage = 'driver intake and shared queue';
  const page = await home(driver);
  const booking = page.bookings[0].id;
  assert.ok(availableTopics(page.cases, booking).includes('billing'));
  const input = { requestId: key(), category: 'billing', description: 'Confidential driver billing issue' };
  const submit = '/bookings/' + booking + '/disputes';
  const receipt = await request(driver, submit, 200, input);
  const id = checkReceipt(receipt, input.category);
  assert.equal(receipt.replayed, false);
  assert.deepEqual(await request(driver, submit, 200, input), { ...receipt, replayed: true });
  const path = '/disputes/' + id, base = '/admin' + path, actions = base + '/actions';
  const window = path + '/response-window', messages = path + '/responses';
  const command = (action, revision, extra) => ({ requestId: key(), action, revision, ...extra });
  const post = (agent, action, revision, extra) => request(agent, actions, 200, command(action, revision, extra));
  const locate = async person => (await home(person)).cases.find(row => row.id === id);
  async function status() {
    const row = await locate(driver);
    const data = await request(driver, path, 200);
    privateCheck(data);
    assert.equal(row.status, data.status);
    return parseDetail(row, await request(driver, window, 200), data);
  }
  async function current(agent) {
    const raw = await getTestDisputeQueue(agent.auth);
    privateCheck(raw);
    const queue = queueView(raw);
    assert.deepEqual(queue, raw);
    const row = queue.items.find(item => item.id === id);
    assert.ok(row);
    const state = await request(agent, base, 200);
    assert.equal(state.assignedToMe, row.owner === queue.self);
    for (const field of ['revision','status','outcome','category','kind']) assert.equal(state[field], row[field]);
    return { row, ...allowedActions(row, queue) };
  }
  assert.equal((await status()).status, 'opened');
  assert.ok((await current(investigator)).claim);
  assert.equal(await locate(host), undefined);
  assert.ok(!availableTopics((await home(driver)).cases, booking).includes('billing'));
  await post(investigator, 'claim', 1);
  assert.ok((await current(investigator)).investigate);
  await post(investigator, 'investigate', 2);
  console.log('PASS: Shared driver intake, duplicate receipt, participant status and administrator queue');

  async function inspect(agent, revision) {
    const { row, inspect } = await current(agent);
    assert.ok(inspect);
    const record = await request(agent, base + '/inspect', 200, { revision });
    const list = await request(agent, base + '/responses/list', 200, { revision });
    privateCheck(list);
    const inspection = parseInspection(row, record, list);
    assert.equal(inspection.description, input.description);
    return inspection;
  }
  const read = entry => base + '/responses/' + entry.id + '/inspect';
  async function invite(agent, revision) {
    assert.ok((await current(agent)).invite);
    await request(agent, base + '/invite', 200, { revision });
    assert.equal((await current(agent)).invite, false);
    const invited = await locate(host);
    assert.ok(invited);
    keys(invited, 'id bookingId sent status');
    assert.equal(invited.status, 'invited');
    assert.equal(invited.bookingId, booking);
    assert.equal((await home(host)).cases.filter(c => c.status === 'invited').length, 2);
    await request(host, path, 404);
    return parseDetail(invited, await request(host, window, 200));
  }
  stage = 'new invitation in host directory';
  await inspect(investigator, 3);
  assert.equal((await invite(investigator, 3)).remaining, 5);
  const png = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#38e88a' } })
    .withMetadata().png().toBuffer();
  const reply = { requestId: key(), revision: 3, text: 'Confidential host evidence',
    image: photo({ contentType: 'image/png', base64: png.toString('base64') }) };
  const first = await request(host, messages, 200, reply);
  const evidenceId = checkReceipt(first, null, true);
  assert.deepEqual(await request(host, messages, 200, reply), { ...first, replayed: true });
  assert.equal((await locate(host)).sent, 1);
  const oldView = await inspect(investigator, 3);
  assert.equal(oldView.entries[0].id, evidenceId);
  const imagePath = read(oldView.entries[0]);
  const evidence = responseView(oldView.entries[0], await request(investigator, imagePath, 200, { revision: 3 }));
  assert.match(evidence.src, /^data:image\/jpeg;base64,/);
  assert.equal(evidence.text, reply.text);
  assert.ok(readyToResolve((await current(investigator)).row, 'Investigator', oldView, [evidenceId]));
  console.log('PASS: Newly created host invitation, private photo submission and investigator review');

  stage = 'assignment change and renewed invitation';
  const target = (await current(supervisor)).assign.find(t => t.alias === 'Supervisor');
  await post(supervisor, 'assign', 3, { assigneeId: target.id });
  assert.equal(await locate(host), undefined);
  await request(host, window, 404);
  await post(supervisor, 'investigate', 4);
  await request(investigator, imagePath, 403, { revision: 5 });
  assert.equal(await locate(host), undefined);
  const fresh = await inspect(supervisor, 5);
  assert.equal((await invite(supervisor, 5)).remaining, 4);
  const decision = command('resolve', 5, decisionInput('inconclusive', 'Confidential supervisor finding'));
  await request(supervisor, actions, 409, decision);
  const reopened = responseView(fresh.entries[0], await request(supervisor, imagePath, 200, { revision: 5 }));
  assert.deepEqual(reopened, evidence);
  assert.ok(readyToResolve((await current(supervisor)).row, 'Supervisor', fresh, [evidenceId]));
  console.log('PASS: Handoff hides stale access, renewed invitation retains quota and new owner must inspect evidence');

  stage = 'late reply and resolution';
  const late = { revision: 5, requestId: key(), text: 'Confidential late clarification' };
  const lateId = checkReceipt(await request(host, messages, 200, late), null, false);
  assert.equal(readyToResolve((await current(supervisor)).row, 'Supervisor', fresh, [evidenceId]), false);
  await request(supervisor, actions, 409, decision);
  const updated = await inspect(supervisor, 5);
  const last = updated.entries.find(e => e.id === lateId);
  const clarification = responseView(last, await request(supervisor, read(last), 200, { revision: 5 }));
  assert.equal(clarification.text, late.text);
  assert.equal(clarification.src, null);
  assert.ok(readyToResolve((await current(supervisor)).row, 'Supervisor', updated, [evidenceId, lateId]));
  const done = await request(supervisor, actions, 200, decision);
  assert.equal(done.replayed, false);
  assert.deepEqual(await request(supervisor, actions, 200, decision), { ...done, replayed: true });
  assert.deepEqual(await status(), { status: 'resolved', revision: 6, remaining: 0, outcome: decision.outcome });
  assert.equal(await locate(host), undefined);
  await request(host, window, 404);
  const final = await current(supervisor);
  assert.equal(final.row.status, 'resolved');
  assert.equal(final.row.outcome, decision.outcome);
  assert.ok(!final.claim && !final.inspect && !final.investigate && !final.invite && !final.assign.length);
  console.log('PASS: Late reply blocks resolution in the dashboard logic and API until reviewed, with safe retry');

  stage = 'audit reconciliation';
  const filter = { caseId: new mongoose.Types.ObjectId(id) };
  for (const [model, action, count] of [[DisputeEvent, 'opened', 1], [DisputeResponse, 'respond', 2],
    [DisputeEvidenceAccess, 'read', 3], [DisputeInspection, 'inspect', 4], [DisputeInvitation, 'invite', 2]]) {
    assert.equal(await model.countDocuments(filter), count);
    assert.equal(final.row.history.filter(e => e.action === action).length, count);
  }
  const changes = await DisputeStep.find(filter).sort({ revision: 1 }).lean();
  assert.deepEqual(changes.map(s => [s.revision, s.action]),
    [[2,'claim'],[3,'investigate'],[4,'assign'],[5,'investigate'],[6,'resolve']]);
  assert.deepEqual(final.row.history.filter(h => changes.some(s => s.action === h.action)).map(h => h.revision), [2,3,4,5,6]);
  const resolution = changes.at(-1);
  assert.ok(await DisputeInspection.exists({ ...filter, _id: resolution.inspectionId, actorId: resolution.actorId,
    revision: 5, loginId: resolution.loginId }));
  const entries = await DisputeResponse.find(filter).select('+contentHash').lean();
  for (const entry of entries) {
    assert.ok(await DisputeEvidenceAccess.exists({ ...filter, responseId: entry._id, contentHash: entry.contentHash,
      actorId: resolution.actorId, loginId: resolution.loginId, revision: 5 }));
  }
  assert.deepEqual(await snapshot(), before);
  process.env.DISPUTE_DESK_TEST_ENABLED = 'false';
  await assert.rejects(getTestDisputeQueue(supervisor.auth), error => error.status === 503);
  console.log('PASS: Audit totals, inspection linkage, evidence digests, source record stability and desk deactivation');
} catch (error) {
  console.error('FAIL: Dispute integration at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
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
      console.log('PASS: Temporary dispute integration database removed');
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
