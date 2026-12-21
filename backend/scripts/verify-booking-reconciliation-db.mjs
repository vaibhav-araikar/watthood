import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import Booking from '../src/models/booking.model.js';
import BookingSlot from '../src/models/bookingSlot.model.js';
import Charger from '../src/models/charger.model.js';
import ChargingSession from '../src/models/chargingSession.model.js';
import Authorization from '../src/models/chargingAuthorization.model.js';
import MeterReading from '../src/models/meterReading.model.js';
import MeterEvidence from '../src/models/meterEvidence.model.js';
import NotificationOutbox from '../src/models/notificationOutbox.model.js';
import { Dispute } from '../src/models/dispute.model.js';
import Receipt from '../src/models/bookingReconciliation.model.js';
import { SLOT_MS,bookingSlots } from '../src/utils/booking.js';
import { reason,scanKey } from '../src/utils/bookingReconciliation.js';
import { reconcileEndedBookings as scan } from '../src/services/bookingReconciliation.service.js';

const oid = () => new mongoose.Types.ObjectId();
const hex = n => randomBytes(n).toString('hex');
const name = 'wh_test_reconcile_'+hex(8);
const models = [Booking,BookingSlot,Charger,ChargingSession,MeterReading,MeterEvidence,
  NotificationOutbox,Dispute,Receipt,Authorization];
const edge = Math.floor(Date.now()/SLOT_MS)*SLOT_MS;
const flag = 'BOOKING_RECONCILIATION_TEST_ENABLED';
const previous = process.env[flag];
let owned,stage = 'disposable database gate';

async function fixture(offset = -2,status = null) {
  const endsAt = new Date(edge+offset*SLOT_MS),startsAt = new Date(+endsAt-2*SLOT_MS);
  const links = { driverId:oid(),hostId:oid(),vehicleId:oid(),chargerId:oid(),powerKW:7.4,pricePerKWhPaise:1000 };
  await Charger.collection.insertOne({ _id:links.chargerId,hostId:links.hostId,status:'approved',
    availabilityStatus:'available',archivedAt:null,__v:0 });
  const b = await Booking.create({ ...links,startsAt,endsAt,status:'confirmed',revision:1,connector:'type2',
    responseDeadline:new Date(+startsAt-60000),idempotencyKey:hex(16) });
  const slots = await BookingSlot.insertMany(bookingSlots(startsAt,endsAt).map(time =>
    ({ bookingId:b._id,chargerId:b.chargerId,startsAt:time })));
  if (!status) return { b,slots };
  const ready = status === 'ready_to_start';
  const s = await ChargingSession.create({ ...links,bookingId:b._id,status,revision:ready ? 2 : 0,
    checkedInAt:startsAt,initialReadingId:ready ? oid() : undefined });
  if (ready) {
    const submittedBy = oid();
    const evidence = await MeterEvidence.create({ sessionId:s._id,chargerId:b.chargerId,submittedBy,
      bytes:randomBytes(24),sanitizerVersion:1,mime:'image/png',digest:hex(32) });
    await MeterReading.create({ _id:s.initialReadingId,sessionId:s._id,chargerId:b.chargerId,submittedBy,
      readingType:'initial',source:'manual',readingWh:1100,evidenceId:String(evidence._id),
      recordedAt:startsAt,verificationStatus:'verified',verifiedBy:b.driverId,verifiedAt:new Date(+startsAt+1000) });
    await Authorization.create({ _id:s._id,digest:hex(32),issues:1,attempts:0,sessionRevision:1,
      expiresAt:+startsAt+60000,consumedAt:+startsAt });
  }
  return { b,s,slots };
}

async function released({ b,s }) {
  const updated = await Booking.findById(b._id).lean();
  assert.equal(updated.status,'cancelled');
  assert.equal(updated.revision,2);
  assert.equal(await BookingSlot.countDocuments({bookingId:b._id}),0);
  const receipt = await Receipt.findById(b._id).lean();
  assert.equal(receipt.reason,reason);
  assert.equal(receipt.revision,2);
  assert.equal(receipt.releasedSlots,2);
  assert.equal(receipt.sessionCancelled,!!s);
  assert.ok(receipt.reconciledAt >= b.endsAt);
  assert.equal((await Charger.findById(b.chargerId).lean()).availabilityStatus,'available');
  const events = await NotificationOutbox.find({bookingId:b._id}).lean();
  assert.equal(events.length,1);
  assert.equal(events[0]._id,String(b._id)+':2');
  assert.equal(events[0].bookingStatus,'cancelled');
  assert.equal(events[0].state,'pending');
  if (s) {
    const result = await ChargingSession.findById(s._id).lean();
    assert.equal(result.status,'cancelled');
    assert.equal(result.revision,s.revision+1);
    assert.deepEqual(result.initialReadingId,s.initialReadingId);
    assert.equal(result.electricityCostPaise,null);
  }
}

async function snapshot(list = models) {
  const state = [];
  for (const m of list) state.push(await m.collection.find({}).sort({_id:1}).toArray());
  return state;
}
try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI,/^mongodb(\+srv)?:\/\//);
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{
    dbName:name,autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:15000
  });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName,name);
  assert.match(name,/^wh_test_reconcile_[a-f0-9]{16}$/);
  const hello = await db.command({hello:1});
  assert.ok(hello.setName && hello.isWritablePrimary);
  assert.equal((await db.listCollections().toArray()).length,0);
  owned = db;
  for (const m of models) {
    await m.createCollection();
    await m.createIndexes();
  }
  delete process.env[flag];
  await assert.rejects(scan(),/disabled/);
  process.env[flag] = 'true';
  await Dispute.collection.createIndex({bookingId:1});
  await assert.rejects(scan(),/index/);
  await Booking.collection.createIndex({...scanKey});
  const current = await fixture(3);
  const eligible = await fixture();
  await BookingSlot.collection.dropIndex('chargerId_1_startsAt_1');
  await assert.rejects(scan(),/index/);
  await BookingSlot.createIndexes();
  assert.equal(await Receipt.countDocuments(),0);
  console.log('PASS: Test activation, missing scan index and missing reservation uniqueness protection');

  stage = 'concurrent reconciliation';
  const ready = await fixture(-2,'ready_to_start'),checked = await fixture(-2,'checked_in');
  const preserved = [MeterReading,MeterEvidence,Authorization];
  const original = await snapshot(preserved);
  const results = await Promise.all([scan(),scan()]);
  assert.equal(results.reduce((n,r) => n+r.released,0),3);
  assert.ok(results.every(r => r.failed === 0 && r.held === 0));
  for (const f of [eligible,ready,checked]) await released(f);
  assert.deepEqual(await snapshot(preserved),original);
  assert.equal(await Receipt.countDocuments(),3);
  assert.equal((await Booking.findById(current.b._id)).status,'confirmed');
  assert.equal(await BookingSlot.countDocuments({bookingId:current.b._id}),2);
  const replay = await snapshot();
  assert.equal((await scan()).released,0);
  assert.deepEqual(await snapshot(),replay);
  console.log('PASS: Competing workers, single cancellation per booking, future holds, unchanged readings and credentials');

  stage = 'transaction rollback';
  const rollback = await fixture(-3,'ready_to_start');
  const before = await snapshot();
  const create = NotificationOutbox.create;
  let injected = false;
  try {
    NotificationOutbox.create = async function (docs,options) {
      await create.call(this,docs,options);
      assert.ok(await Receipt.exists({_id:rollback.b._id}).session(options.session));
      assert.equal(await BookingSlot.countDocuments({bookingId:rollback.b._id}).session(options.session),0);
      injected = true;
      throw new Error('Simulated post-write failure');
    };
    const result = await scan();
    assert.ok(injected);
    assert.equal(result.failed,1);
    assert.equal(result.released,0);
  } finally { NotificationOutbox.create = create; }
  assert.deepEqual(await snapshot(),before);
  assert.equal((await scan()).released,1);
  await released(rollback);
  console.log('PASS: Forced post-outbox failure rolled back all writes and retry released the exact holds');

  stage = 'cursor rotation and repair';
  const broken = await fixture(-6);
  await BookingSlot.deleteOne({_id:broken.slots[0]._id});
  const equal = [await fixture(-5),await fixture(-5)];
  let after = null;
  for (const expected of ['held','released','released']) {
    const page = await scan({limit:1,after});
    assert.equal(page[expected],1);
    after = page.next;
  }
  assert.equal(after,null);
  for (const f of equal) await released(f);
  assert.equal(await BookingSlot.countDocuments({bookingId:broken.b._id}),1);
  await BookingSlot.collection.insertOne(broken.slots[0].toObject());
  assert.equal((await scan()).released,1);
  await released(broken);
  console.log('PASS: Incomplete holds retained, tied deadlines paged without starvation and repaired booking recovered');

  stage = 'unsafe state isolation';
  const occupied = await fixture(), other = await fixture(), disputed = await fixture();
  await Charger.collection.updateOne({_id:occupied.b.chargerId},{$set:{availabilityStatus:'occupied'}});
  await ChargingSession.collection.insertOne({bookingId:oid(),chargerId:other.b.chargerId,status:'in_progress'});
  await Dispute.collection.insertOne({bookingId:disputed.b._id,kind:'report',reporterId:oid(),requestId:hex(16)});
  const wrong = await fixture(-2,'checked_in'), stopped = await fixture(-2,'checked_in');
  await ChargingSession.collection.updateOne({_id:wrong.s._id},{$set:{vehicleId:oid()}});
  await ChargingSession.collection.updateOne({_id:stopped.s._id},{$set:{status:'awaiting_final_verification'}});
  const missing = await fixture(-2,'ready_to_start');
  await MeterEvidence.collection.deleteOne({sessionId:missing.s._id});
  const unsafe = await snapshot();
  assert.deepEqual(await scan(),{released:0,held:6,failed:0,skipped:0,next:null});
  assert.deepEqual(await snapshot(),unsafe);
  delete process.env[flag];
  await assert.rejects(scan(),/disabled/);
  console.log('PASS: Occupancy, reports, foreign links, stopped sessions, missing evidence and deactivation');
} catch (error) {
  console.error('FAIL: Booking reconciliation at '+stage+' ('+error.name+')');
  process.exitCode = 1;
} finally {
  if (previous === undefined) delete process.env[flag];
  else process.env[flag] = previous;
  try {
    if (owned) {
      assert.equal(owned,mongoose.connection.db);
      assert.equal(owned.databaseName,name);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary reconciliation database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only '+name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
