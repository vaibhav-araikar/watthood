import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { evidenceModels, DisputeResponse, DisputeEvidenceAccess } from '../src/models/disputeEvidence.model.js';
import { submitTestResponse as submit, getTestResponseWindow as windowFor, inviteTestRespondent as invite,
  listTestResponses as list, inspectTestResponse as read } from '../src/services/disputeLifecycle.service.js';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { Dispute, DisputeEvent } from '../src/models/dispute.model.js';
import { DisputeStep, DisputeInspection } from '../src/models/disputeLifecycle.model.js';
import { openTestCase } from '../src/services/disputeIntake.service.js';
import { changeTestCase as change, getTestCaseStatus as status, getTestCaseSummary as summary,
  inspectTestCase as inspect } from '../src/services/disputeLifecycle.service.js';

const oid = () => new mongoose.Types.ObjectId();
const key = () => randomBytes(16).toString('hex');
const command = (action, revision, extra = {}) => ({ action, revision, requestId: key(), ...extra });
const resolve = revision => command('resolve', revision, { outcome: 'upheld', finding: 'Private investigation finding' });
const rejects = (promise, code) => assert.rejects(promise, error => error.status === code);
const name = 'wh_test_disputes_' + randomBytes(10).toString('hex');
let owned, stage = 'isolated database';
try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI, /^mongodb(\+srv)?:\/\//);
  delete process.env.DISPUTES_TEST_ENABLED;
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI, {
    dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000
  });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_disputes_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  await rejects(summary({}, oid()), 503);
  process.env.DISPUTES_TEST_ENABLED = 'true';
  for (const model of [Dispute, DisputeEvent, DisputeStep, DisputeInspection]) {
    await model.createCollection();
    await model.createIndexes();
  }
  await db.createCollection('testDisputeGuards');
  const insert = (table, data) => db.collection(table).insertOne(data);
  const update = (table, id, fields) => db.collection(table).updateOne({ _id: oidFrom(id) }, { $set: fields });
  function oidFrom(id) { return new mongoose.Types.ObjectId(String(id)); }
  const expiresAt = new Date(Date.now() + 1800000);
  async function login(adminId) {
    const sessionId = oid();
    await insert('adminSessions', { _id: sessionId, adminId: oidFrom(adminId), expiresAt, revokedAt: null });
    return { admin: { id: String(adminId) }, sessionId: String(sessionId) };
  }
  async function admin(role, permission = true, canAssign = false) {
    const _id = oid();
    await insert('admins', { _id, status: 'active', role });
    if (permission) await insert('testDisputeGrants', { _id, enabled: true, role, permission: 'disputes:manage', canAssign });
    return login(_id);
  }
  async function account(userId, role) {
    const sessionId = oid();
    await insert('users', { _id: userId, accountStatus: 'active', emailVerifiedAt: new Date(), role });
    await insert('authSessions', { _id: sessionId, userId, expiresAt, revokedAt: null });
    return { scope: 'account', userId: String(userId), sessionId: String(sessionId) };
  }
  const { host, booking, session, charger, initial, final } = sessionReviewFixture();
  for (const [table, record] of [['hosts', host], ['bookings', booking], ['chargingSessions', session],
    ['chargers', charger], ['meterReadings', initial], ['meterReadings', final]]) await insert(table, record);
  await insert('paymentSettlementJournal', { bookingId: booking._id, marker: 'untouched' });
  const driver = await account(booking.driverId, 'driver');
  const owner = await account(host.userId, 'verified_host');
  const privateText = 'Synthetic private case text';
  const open = (category, auth = driver) => openTestCase(auth, booking._id, { category, description: privateText, requestId: key() });
  const { id } = await open('billing');
  const other = await open('conduct', owner);
  const admins = [await admin('support_admin'), await admin('operations_admin')];
  const supervisor = await admin('super_admin', true, true);
  const denied = await admin('super_admin', false);
  const stranger = await account(oid(), 'driver');
  const snapshot = async () => {
    const map = {};
    for (const table of ['disputes','disputeEvents','paymentSettlementJournal','bookings','chargingSessions',
      'meterReadings','bookingSlots','chargers','reviews','invoices','paymentCheckouts','paymentEvents']) {
      map[table] = await db.collection(table).find().sort({ _id: 1 }).toArray();
    }
    return map;
  };
  const original = await snapshot();
  stage = 'test indexes and participant boundaries';
  const [first, second] = admins;
  const message = (revision, text = 'Synthetic participant response') => ({ revision, requestId: key(), text });
  const input = message(1);
  const image = { contentType: 'image/png', bytes: await sharp({ create: {
    width: 240, height: 140, channels: 3, background: '#38e88a' } }).withMetadata().png().toBuffer() };
  for (const model of evidenceModels) await model.createCollection();
  await rejects(submit(driver, id, input), 503);
  for (const model of evidenceModels) await model.createIndexes();
  await rejects(windowFor(stranger, id), 404);
  await rejects(submit(owner, id, input, image), 404);
  await rejects(submit(driver, other.id, input), 404);
  await rejects(submit(driver, id, { ...input, actorId: driver.userId }), 400);
  await rejects(submit(driver, id, input, { ...image, contentType: 'image/jpeg' }), 400);
  assert.equal(await DisputeResponse.countDocuments(), 0);
  assert.deepEqual(await windowFor(driver, id), { revision: 1, remaining: 5 });
  console.log('PASS: Evidence index checks, participant isolation and malformed upload rejection');

  async function rollback(model, work) {
    const create = model.create;
    let reached = false;
    try {
      model.create = async function (...args) {
        await create.apply(this, args);
        reached = true;
        throw new Error('Forced failure');
      };
      await rejects(work(), 503);
    } finally { model.create = create; }
    assert.ok(reached);
  }
  stage = 'private file storage and transaction replay';
  await rollback(DisputeResponse, () => submit(driver, id, input, image));
  assert.equal(await DisputeResponse.countDocuments(), 0);
  const pair = await Promise.all([submit(driver, id, input, image), submit(driver, id, input, image)]);
  assert.deepEqual(pair.map(r => r.replayed).sort(), [false, true]);
  const receipt = pair[0];
  assert.equal(receipt.id, pair[1].id);
  assert.deepEqual(Object.keys(receipt).sort(), ['createdAt','hasImage','id','replayed']);
  assert.equal(receipt.hasImage, true);
  await rejects(submit(driver, id, message(1), image), 409);
  await rejects(submit(driver, id, input), 409);
  await rejects(submit(driver, id, { ...input, text: 'Changed' }, image), 409);
  const saved = await DisputeResponse.findById(receipt.id);
  for (const field of ['text','bytes','contentHash','imageHash','requestId']) assert.equal(saved[field], undefined);
  assert.deepEqual(saved.toJSON(), {});
  assert.equal((await windowFor(driver, id)).remaining, 4);
  console.log('PASS: Atomic response rollback, concurrent replay, private storage and duplicate image checks');

  async function start(target, actor) {
    await change(actor, target, command('claim', 1));
    await change(actor, target, command('investigate', 2));
  }
  stage = 'investigator and respondent permissions';
  await start(id, first);
  await rejects(list(first, id, 3), 409);
  await rejects(invite(first, id, 3), 409);
  await inspect(first, id, 3);
  await rejects(invite(second, id, 3), 403);
  await rejects(read(denied, id, 3, receipt.id), 403);
  await rejects(read(second, id, 3, receipt.id), 403);
  await rejects(read(driver, id, 3, receipt.id), 401);
  assert.deepEqual(await invite(first, id, 3), { invited: true, revision: 3, replayed: false });
  assert.equal((await invite(first, id, 3)).replayed, true);
  await rejects(status(owner, id), 404);
  await rejects(windowFor(stranger, id), 404);
  await rejects(submit(owner, id, message(1)), 409);
  await update('hosts', host._id, { status: 'suspended' });
  await rejects(submit(owner, id, message(3)), 404);
  await update('hosts', host._id, { status: 'approved' });
  const reply = await submit(owner, id, message(3, 'Counterparty note'));
  assert.equal(reply.hasImage, false);
  await start(other.id, second);
  await inspect(second, other.id, 3);
  await rejects(invite(second, other.id, 3), 404);
  await rejects(windowFor(driver, other.id), 404);
  await rejects(read(second, other.id, 3, receipt.id), 404);
  const entries = await list(first, id, 3);
  assert.deepEqual(entries.map(r => r.side), ['reporter','respondent']);
  for (const row of entries) assert.deepEqual(Object.keys(row).sort(), ['createdAt','hasImage','id','side']);
  assert.equal(await DisputeEvidenceAccess.countDocuments(), 0);
  console.log('PASS: Invitation restricted to the booking counterpart, private reports and case-bound evidence');

  stage = 'mandatory inspection and fresh review';
  await rejects(change(first, id, resolve(3)), 409);
  await rollback(DisputeEvidenceAccess, () => read(first, id, 3, receipt.id));
  assert.equal(await DisputeEvidenceAccess.countDocuments(), 0);
  const content = await read(first, id, 3, receipt.id);
  assert.equal(content.text, input.text);
  assert.equal(content.image.contentType, 'image/jpeg');
  const meta = await sharp(content.image.bytes).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.ok(!meta.exif && !meta.xmp && !meta.icc);
  await rejects(change(first, id, resolve(3)), 409);
  assert.equal((await read(first, id, 3, reply.id)).image, null);
  const renewed = await login(first.admin.id);
  await inspect(renewed, id, 3);
  await rejects(change(renewed, id, resolve(3)), 409);
  await DisputeEvidenceAccess.collection.updateMany({ caseId: oidFrom(id) }, { $set: { createdAt: new Date(0) } });
  await rejects(change(first, id, resolve(3)), 409);
  for (const item of entries) await read(first, id, 3, item.id);
  const late = await submit(driver, id, message(3, 'Added after inspection'));
  await rejects(change(first, id, resolve(3)), 409);
  await read(first, id, 3, late.id);
  await change(supervisor, id, command('assign', 3, { assigneeId: second.admin.id }));
  await rejects(windowFor(owner, id), 404);
  await rejects(read(first, id, 3, receipt.id), 409);
  await change(second, id, command('investigate', 4));
  await inspect(second, id, 5);
  await rejects(change(second, id, resolve(5)), 409);
  await rejects(read(first, id, 5, receipt.id), 403);
  await rejects(submit(owner, id, message(5)), 404);
  for (const item of await list(second, id, 5)) await read(second, id, 5, item.id);
  console.log('PASS: Audited attachment access, expiry, login binding, late submissions and reassignment');

  stage = 'integrity verification';
  const raw = await DisputeResponse.collection.findOne({ _id: oidFrom(receipt.id) });
  await update('disputeResponses', receipt.id, { bytes: Buffer.from('Corrupt synthetic data') });
  await rejects(read(second, id, 5, receipt.id), 409);
  await rejects(change(second, id, resolve(5)), 409);
  await update('disputeResponses', receipt.id, { bytes: raw.bytes });
  await update('testDisputeGrants', second.admin.id, { enabled: false });
  await rejects(read(second, id, 5, receipt.id), 403);
  await update('testDisputeGrants', second.admin.id, { enabled: true });
  stage = 'response versus resolution';
  const race = await Promise.allSettled([submit(driver, id, message(5, 'Final supporting response')),
    change(second, id, resolve(5))]);
  assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(race.find(r => r.status === 'rejected').reason.status, 409);
  if (race[0].status === 'fulfilled') {
    assert.equal((await status(driver, id)).status, 'investigating');
    await read(second, id, 5, race[0].value.id);
    await change(second, id, resolve(5));
  }
  assert.equal((await status(driver, id)).status, 'resolved');
  await rejects(submit(driver, id, message(6)), 409);
  await rejects(read(second, id, 6, receipt.id), 409);
  assert.equal((await submit(driver, id, input, image)).replayed, true);
  assert.equal((await windowFor(driver, id)).remaining, 0);
  console.log('PASS: Tamper detection, revoked grants, upload versus resolution and closed-case rejection');

  stage = 'quota and isolation';
  for (let i = 0; i < 4; i++) await submit(owner, other.id, message(3, 'Reply ' + i));
  const limit = await Promise.allSettled([submit(owner, other.id, message(3, 'Reply A')),
    submit(owner, other.id, message(3, 'Reply B'))]);
  assert.equal(limit.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(limit.find(item => item.status === 'rejected').reason.status, 409);
  assert.equal((await list(second, other.id, 3)).length, 5);
  await update('authSessions', owner.sessionId, { revokedAt: new Date() });
  await rejects(windowFor(owner, other.id), 401);
  await update('adminSessions', second.sessionId, { revokedAt: new Date() });
  await rejects(list(second, other.id, 3), 401);
  assert.deepEqual(await snapshot(), original);
  delete process.env.DISPUTES_TEST_ENABLED;
  await rejects(windowFor(driver, id), 503);
  console.log('PASS: Concurrent response limit, session revocation and unchanged source records');
} catch (error) {
  console.error('FAIL: Dispute evidence at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      assert.equal(owned.databaseName, name);
      assert.match(name, /^wh_test_disputes_[a-f0-9]{20}$/);
      assert.equal(await owned.dropDatabase(), true);
      console.log('PASS: Temporary dispute evidence database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
