import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import { submitTestSessionReview as submit } from '../src/services/sessionReview.service.js';
import Review from '../src/models/sessionReview.model.js';
import { ReviewEvent, ReviewInspection } from '../src/models/reviewModeration.model.js';
import {
  inspectTestReview as inspect, decideTestReview as decide, reportTestReview as report,
  getTestRating as rating, listTestReceivedReviews as list
} from '../src/services/reviewModeration.service.js';

const oid = () => new mongoose.Types.ObjectId();
const code = expected => e => e.status === expected;
const dbName = 'wh_test_reviews_' + randomBytes(10).toString('hex');
const hostScores = 'driver_to_host';
const driverScores = 'host_to_driver';
const none = { count: 0, average: null };
const publish = { revision: 0, action: 'publish', reason: 'meets_guidelines' };
const reject = { revision: 0, action: 'reject', reason: 'unrelated' };
const complaint = { revision: 1, reason: 'privacy' };
const expiresAt = new Date(Date.now() + 3600000);
let owned;
let stage = 'isolated replica set';
try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  await mongoose.connect(uri, { dbName, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, dbName);
  assert.match(dbName, /^wh_test_reviews_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  stage = 'indexes and fixtures';
  for (const model of [Review, ReviewEvent, ReviewInspection]) {
    await model.createCollection();
    await model.createIndexes();
  }
  const indexes = await ReviewEvent.collection.indexes();
  for (const name of ['review_revision', 'one_recipient_report']) {
    assert.ok(indexes.some(index => index.name === name && index.unique));
  }
  const insert = (name, doc) => db.collection(name).insertOne(doc);
  const update = async (name, _id, fields) => {
    const result = await db.collection(name).updateOne({ _id: new mongoose.Types.ObjectId(_id) }, { $set: fields });
    assert.equal(result.matchedCount, 1);
  };
  async function user(role) {
    const userId = oid(), login = oid();
    await insert('users', { _id: userId, role, accountStatus: 'active', emailVerifiedAt: new Date() });
    await insert('authSessions', { _id: login, userId, expiresAt, revokedAt: null });
    return { userId: String(userId), sessionId: String(login), scope: 'account' };
  }
  async function adminLogin(adminId) {
    const login = oid();
    await insert('adminSessions', { _id: login, adminId, expiresAt, revokedAt: null });
    return { admin: { id: String(adminId) }, sessionId: String(login) };
  }
  async function admin(role, enabled = true) {
    const adminId = oid();
    await insert('admins', { _id: adminId, role, status: 'active' });
    await insert('testReviewGrants', { _id: adminId, role, permission: 'reviews:moderate', enabled });
    return adminLogin(adminId);
  }
  const driver = await user('driver');
  const host = await user('verified_host');
  const outsider = await user('driver');
  const first = await admin('operations_admin');
  const second = await admin('super_admin');
  const analyst = await admin('analyst');
  const ungranted = await admin('super_admin', false);
  const sameAdmin = await adminLogin(new mongoose.Types.ObjectId(first.admin.id));
  const profile = { _id: oid(), userId: new mongoose.Types.ObjectId(host.userId), status: 'approved' };
  await insert('hosts', profile);
  async function completed() {
    const { booking, session, charger, initial, final } = sessionReviewFixture();
    for (const record of [session, booking]) {
      record.driverId = new mongoose.Types.ObjectId(driver.userId);
      record.hostId = profile._id;
    }
    charger.hostId = profile._id;
    for (const reading of [initial, final]) {
      reading.submittedBy = profile.userId;
      reading.verifiedBy = session.driverId;
    }
    for (const [name, doc] of [['bookings', booking], ['chargingSessions', session], ['chargers', charger],
      ['meterReadings', initial], ['meterReadings', final]]) await insert(name, doc);
    return String(session._id);
  }
  const one = await completed();
  const a = (await submit(driver, one, { rating: 5, comment: 'Private sample' })).id;
  const b = (await submit(host, one, { rating: 2 })).id;
  const c = (await submit(driver, await completed(), { rating: 4 })).id;
  const d = (await submit(driver, await completed(), { rating: 1 })).id;
  const original = await Review.find().select('+comment').sort({ _id: 1 }).lean();
  stage = 'moderator access and private inspection';
  process.env.NODE_ENV = 'production';
  try { await assert.rejects(inspect(first, a), code(503)); }
  finally { process.env.NODE_ENV = 'test'; }
  await assert.rejects(inspect(driver, a), code(401));
  await assert.rejects(inspect(ungranted, a), code(403));
  await assert.rejects(inspect({ ...analyst, admin: { ...analyst.admin, role: 'super_admin' } }, a), code(403));
  await assert.rejects(inspect({ ...first, sessionId: second.sessionId }, a), code(401));
  await update('adminSessions', first.sessionId, { revokedAt: new Date() });
  await assert.rejects(inspect(first, a), code(401));
  await update('adminSessions', first.sessionId, { revokedAt: null });
  await update('admins', first.admin.id, { status: 'suspended' });
  await assert.rejects(inspect(first, a), code(401));
  await update('admins', first.admin.id, { status: 'active' });
  await assert.rejects(decide(first, a, publish), code(409));
  assert.equal(await ReviewInspection.countDocuments(), 0);
  const detail = await inspect(first, a);
  assert.deepEqual(detail, { id: a, direction: hostScores, rating: 5, comment: 'Private sample',
    revision: 0, state: 'pending', reportReason: null });
  await assert.rejects(decide(sameAdmin, a, publish), code(409));
  await assert.rejects(decide(second, a, publish), code(409));
  await update('testReviewGrants', first.admin.id, { enabled: false });
  await assert.rejects(decide(first, a, publish), code(403));
  await update('testReviewGrants', first.admin.id, { enabled: true });
  await ReviewInspection.collection.updateOne({ reviewId: new mongoose.Types.ObjectId(a) }, { $set: { createdAt: new Date(0) } });
  await assert.rejects(decide(first, a, publish), code(409));
  await inspect(first, a);
  assert.equal(await ReviewEvent.countDocuments(), 0);
  console.log('PASS: Test gate, explicit grant, active admin and fresh session-bound inspection');
  stage = 'publication and separate averages';
  assert.deepEqual(await rating(host, hostScores), none);
  assert.deepEqual(await list(host, hostScores), { items: [], next: null });
  await assert.rejects(report(host, a, { ...complaint, revision: 0 }), code(404));
  assert.deepEqual(await decide(first, a, publish), { id: a, state: 'published', revision: 1 });
  await assert.rejects(decide(first, a, publish), code(409));
  for (const [id, action] of [[b, publish], [c, publish], [d, reject]]) {
    await inspect(first, id);
    await decide(first, id, action);
  }
  const both = { count: 2, average: 4.5 };
  assert.deepEqual(await rating(host, hostScores), both);
  assert.deepEqual(await rating(driver, driverScores), { count: 1, average: 2 });
  assert.deepEqual(await rating(host, driverScores), none);
  assert.deepEqual(await rating(outsider, hostScores), none);
  const page = await list(host, hostScores);
  assert.equal(page.items.length, 2);
  assert.deepEqual(page.items.find(row => row.id === a), { id: a, rating: 5, revision: 1 });
  assert.deepEqual((await list(host, hostScores, page.items[0].id)).items, page.items.slice(1));
  await assert.rejects(list(host, hostScores, 'bad'), code(400));
  console.log('PASS: Pending and rejected exclusion, separate rating summaries and private recipient listing');
  stage = 'report replay and moderation';
  await assert.rejects(report(driver, a, complaint), code(404));
  await assert.rejects(report(outsider, a, complaint), code(404));
  await assert.rejects(report(host, a, { ...complaint, revision: 0 }), code(409));
  await update('authSessions', host.sessionId, { expiresAt: new Date(0) });
  await assert.rejects(report(host, a, complaint), code(401));
  await update('authSessions', host.sessionId, { expiresAt });
  const reports = await Promise.all([report(host, a, complaint), report(host, a, complaint)]);
  assert.equal(reports.filter(row => row.replayed).length, 1);
  assert.equal(await ReviewEvent.countDocuments({ action: 'report' }), 1);
  assert.deepEqual(await rating(host, hostScores), { count: 1, average: 4 });
  assert.deepEqual((await list(host, hostScores)).items.map(row => row.id), [c]);
  await assert.rejects(report(host, a, { ...complaint, reason: 'spam' }), code(409));
  const dismiss = { revision: 2, action: 'dismiss', reason: 'no_violation' };
  await assert.rejects(decide(first, a, dismiss), code(409));
  assert.equal((await inspect(first, a)).reportReason, 'privacy');
  await decide(first, a, dismiss);
  assert.deepEqual(await rating(host, hostScores), both);
  assert.deepEqual(await report(host, a, complaint), { accepted: true, replayed: true });
  await assert.rejects(report(host, a, { ...complaint, revision: 3 }), code(409));
  assert.deepEqual(await rating(host, hostScores), both);
  console.log('PASS: Recipient-only reporting, replay protection, report hold and dismissal');
  stage = 'competing decisions';
  await report(host, c, complaint);
  for (const admin of [first, second]) await inspect(admin, c);
  const remove = { revision: 2, action: 'remove', reason: 'privacy' };
  const race = await Promise.allSettled([decide(first, c, remove), decide(second, c, dismiss)]);
  assert.equal(race.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(race.find(row => row.status === 'rejected').reason.status, 409);
  const winner = race.find(row => row.status === 'fulfilled').value;
  const trail = await ReviewEvent.find({ reviewId: c }).sort({ revision: 1 }).lean();
  assert.deepEqual(trail.map(row => row.revision), [1,2,3]);
  assert.equal(trail[2].state, winner.state);
  assert.equal(String(trail[2].actorId), winner.state === 'removed' ? first.admin.id : second.admin.id);
  if (winner.state === 'published') {
    await inspect(first, c);
    await decide(first, c, { ...remove, revision: 3 });
  }
  assert.deepEqual(await rating(host, hostScores), { count: 1, average: 5 });
  const removed = await inspect(second, c);
  await decide(second, c, { revision: removed.revision, action: 'restore', reason: 'decision_reversed' });
  assert.deepEqual(await rating(host, hostScores), both);
  console.log('PASS: One decision per revision, audited removal and restoration without double counting');
  stage = 'audit rollback and uniqueness';
  const before = await ReviewEvent.countDocuments();
  const rollback = new Error('Fixture rollback');
  await assert.rejects(mongoose.connection.transaction(async tx => {
    await ReviewEvent.create([{ reviewId: d, actorType: 'admin', actorId: first.admin.id, loginId: first.sessionId,
      action: 'restore', reason: 'decision_reversed', previous: 'rejected', state: 'published', revision: 2 }], { session: tx });
    assert.equal(await ReviewEvent.countDocuments().session(tx), before + 1);
    throw rollback;
  }), err => err === rollback);
  await assert.rejects(ReviewEvent.collection.insertOne({ ...trail[2], _id: oid() }), err => err.code === 11000);
  await assert.rejects(ReviewEvent.collection.insertOne({ ...trail[1], _id: oid(), revision: 99 }), err => err.code === 11000);
  assert.equal(await ReviewEvent.countDocuments(), before);
  assert.deepEqual(await rating(host, hostScores), both);
  assert.deepEqual(await Review.find().select('+comment').sort({ _id: 1 }).lean(), original);
  console.log('PASS: Forced rollback, live unique indexes and unchanged private submissions');
} catch (error) {
  console.error('FAIL: Review moderation at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      assert.equal(owned.databaseName, dbName);
      assert.match(dbName, /^wh_test_reviews_[a-f0-9]{20}$/);
      assert.equal(await owned.dropDatabase(), true);
      console.log('PASS: Temporary review moderation database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + dbName);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
