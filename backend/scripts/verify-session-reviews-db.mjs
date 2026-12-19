import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { sessionReviewFixture } from './sessionReviewFixture.mjs';
import Review from '../src/models/sessionReview.model.js';
import { buildSessionReview } from '../src/utils/sessionReview.js';
import { submitTestSessionReview as submit } from '../src/services/sessionReview.service.js';

const name = 'wh_test_reviews_' + randomBytes(10).toString('hex');
const oid = () => new mongoose.Types.ObjectId();
const code = expected => error => error.status === expected;
let owned;
let stage = 'test connection';
try {
  assert.equal(process.env.NODE_ENV, 'test');
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  await mongoose.connect(uri, { dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName, name);
  assert.match(name, /^wh_test_reviews_[a-f0-9]{20}$/);
  const hello = await db.command({ hello: 1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid', 'Transactions required');
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  owned = db;
  stage = 'collection and indexes';
  await Review.createCollection();
  await Review.createIndexes();
  const indexes = await Review.collection.indexes();
  for (const key of ['bookingId', 'sessionId']) {
    assert.ok(indexes.some(index => index.unique &&
      JSON.stringify(index.key) === JSON.stringify({ [key]: 1, direction: 1 })));
  }
  const f = sessionReviewFixture();
  const { booking, session, host, charger, initial, final } = f;
  const id = String(session._id);
  const input = { rating: 5, comment: ' Reliable charging. ' };
  async function account(userId, role) {
    const loginId = oid();
    await db.collection('users').insertOne({ _id: userId, role, emailVerifiedAt: new Date(), accountStatus: 'active', __v: 0 });
    await db.collection('authSessions').insertOne({ _id: loginId, userId, revokedAt: null, expiresAt: new Date(Date.now() + 3600000), __v: 0 });
    return { userId: String(userId), sessionId: String(loginId), scope: 'account' };
  }
  const driver = await account(session.driverId, 'driver');
  const owner = await account(host.userId, 'verified_host');
  const outsider = await account(oid(), 'driver');
  for (const [collection, record] of Object.entries({ hosts: host, chargers: charger, bookings: booking, chargingSessions: session })) {
    await db.collection(collection).insertOne(record);
  }
  await db.collection('meterReadings').insertMany([initial, final]);
  stage = 'environment and participant isolation';
  process.env.NODE_ENV = 'production';
  try { await assert.rejects(submit(driver, id, input), code(503)); }
  finally { process.env.NODE_ENV = 'test'; }
  await assert.rejects(submit({ ...driver, scope: 'admin' }, id, input), code(401));
  await assert.rejects(submit({ ...driver, sessionId: owner.sessionId }, id, input), code(401));
  await assert.rejects(submit(outsider, id, input), code(404));
  await assert.rejects(submit(driver, String(oid()), input), code(404));
  await assert.rejects(submit(driver, id, { ...input, recipientId: outsider.userId }), code(400));
  const change = async (collection, _id, values) => {
    const result = await db.collection(collection).updateOne({ _id }, { $set: values });
    assert.equal(result.matchedCount, 1);
  };
  const login = new mongoose.Types.ObjectId(driver.sessionId);
  await change('authSessions', login, { revokedAt: new Date() });
  await assert.rejects(submit(driver, id, input), code(401));
  await change('authSessions', login, { revokedAt: null, expiresAt: new Date(0) });
  await assert.rejects(submit(driver, id, input), code(401));
  await change('authSessions', login, { expiresAt: new Date(Date.now() + 3600000) });
  await change('users', session.driverId, { accountStatus: 'suspended' });
  await assert.rejects(submit(driver, id, input), code(401));
  await change('users', session.driverId, { accountStatus: 'active' });
  await change('hosts', host._id, { status: 'suspended' });
  await assert.rejects(submit(owner, id, input), code(404));
  await change('hosts', host._id, { status: 'approved' });
  await change('users', host.userId, { role: 'driver' });
  await assert.rejects(submit(owner, id, input), code(404));
  await change('users', host.userId, { role: 'verified_host' });
  console.log('PASS: Test gate, account isolation, expired and revoked logins, suspended users and host approval');
  stage = 'session and meter state';
  for (const [collection, source, field, invalid] of [
    ['bookings', booking, 'status', 'cancelled'],
    ['chargingSessions', session, 'status', 'in_progress'],
    ['chargers', charger, 'hostId', oid()],
    ['meterReadings', final, 'verificationStatus', 'disputed'],
    ['meterReadings', initial, 'verifiedBy', host.userId]
  ]) {
    await change(collection, source._id, { [field]: invalid });
    await assert.rejects(submit(driver, id, input), code(409));
    await change(collection, source._id, { [field]: source[field] });
  }
  assert.equal(await Review.countDocuments(), 0);
  assert.equal((await db.collection('authSessions').findOne({ _id: login })).__v, 0);
  stage = 'rollback after insert';
  const rollback = new Error('Rollback test');
  await assert.rejects(mongoose.connection.transaction(async tx => {
    await Review.create([buildSessionReview(driver.userId, f, input, new Date())], { session: tx });
    assert.equal(await Review.countDocuments().session(tx), 1);
    throw rollback;
  }), error => error === rollback);
  assert.equal(await Review.countDocuments(), 0);
  console.log('PASS: Completed booking and meter checks, rejected writes and forced rollback');
  stage = 'matching concurrent driver submissions';
  const results = await Promise.all([submit(driver, id, input), submit(driver, id, { ...input, comment: input.comment.trim() })]);
  assert.equal(results[0].id, results[1].id);
  assert.equal(results.filter(row => row.replayed).length, 1);
  assert.deepEqual(Object.keys(results[0]).sort(), ['id', 'replayed', 'status']);
  await assert.rejects(submit(driver, id, { ...input, rating: 1 }), code(409));
  await assert.rejects(submit(driver, id, { ...input, comment: 'Changed' }), code(409));
  stage = 'conflicting concurrent host submissions';
  const race = await Promise.allSettled([submit(owner, id, { rating: 3 }), submit(owner, id, { rating: 4 })]);
  assert.equal(race.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(race.find(row => row.status === 'rejected').reason.status, 409);
  assert.equal(await Review.countDocuments({ status: 'pending' }), 2);
  const driverReview = await Review.findById(results[0].id);
  assert.equal(driverReview.comment, undefined);
  assert.deepEqual(driverReview.toJSON(), { id: results[0].id, status: 'pending' });
  const original = await Review.findById(results[0].id).select('+comment').lean();
  assert.equal(original.comment, input.comment.trim());
  assert.equal(original.rating, 5);
  assert.equal(String(original.recipientId), owner.userId);
  const reverse = await Review.findOne({ direction: 'host_to_driver' }).lean();
  assert.equal(String(reverse.recipientId), driver.userId);
  assert.equal(String(reverse.authorId), owner.userId);
  console.log('PASS: One submission in each direction, replay, conflict protection and private receipts');
  stage = 'database uniqueness and immutable submission';
  for (const key of ['bookingId', 'sessionId']) {
    await assert.rejects(Review.collection.insertOne({ ...original, _id: oid(), [key]: oid() }), error => error.code === 11000);
  }
  await assert.rejects(Review.deleteOne({ _id: original._id }).exec(), /append-only/);
  await assert.rejects(Review.updateOne({ _id: original._id }, { $set: { comment: 'Changed' } }).exec(), /append-only/);
  assert.deepEqual(await Review.findById(original._id).select('+comment').lean(), original);
  assert.equal(await Review.countDocuments(), 2);
  assert.deepEqual(await db.collection('chargingSessions').findOne({ _id: session._id }), session);
  assert.deepEqual(await db.collection('bookings').findOne({ _id: booking._id }), booking);
  console.log('PASS: Both unique indexes enforced, review records protected and charging records unchanged');
} catch (error) {
  console.error('FAIL: Session reviews at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  try {
    if (owned) {
      assert.equal(owned.databaseName, name);
      assert.match(name, /^wh_test_reviews_[a-f0-9]{20}$/);
      assert.equal(await owned.dropDatabase(), true);
      console.log('PASS: Temporary review database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
