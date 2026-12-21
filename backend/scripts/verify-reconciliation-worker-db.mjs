import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import mongoose from 'mongoose';
import Booking from '../src/models/booking.model.js';
import BookingSlot from '../src/models/bookingSlot.model.js';
import Charger from '../src/models/charger.model.js';
import ChargingSession from '../src/models/chargingSession.model.js';
import MeterReading from '../src/models/meterReading.model.js';
import MeterEvidence from '../src/models/meterEvidence.model.js';
import NotificationOutbox from '../src/models/notificationOutbox.model.js';
import { Dispute } from '../src/models/dispute.model.js';
import Receipt from '../src/models/bookingReconciliation.model.js';
import { SLOT_MS,bookingSlots } from '../src/utils/booking.js';
import { scanKey } from '../src/utils/bookingReconciliation.js';
import { startTestReconciliationWorker as start } from '../src/services/reconciliationWorker.service.js';

const oid = () => new mongoose.Types.ObjectId();
const hex = n => randomBytes(n).toString('hex');
const name = 'wh_test_reconcile_'+hex(8);
const models = [Booking,BookingSlot,Charger,ChargingSession,MeterReading,MeterEvidence,
  NotificationOutbox,Dispute,Receipt];
const serviceFlag = 'BOOKING_RECONCILIATION_TEST_ENABLED';
const workerFlag = 'RECONCILIATION_WORKER_TEST_ENABLED';
const flags = [serviceFlag,workerFlag];
const previous = flags.map(key => process.env[key]);
const edge = Math.floor(Date.now()/SLOT_MS)*SLOT_MS;
const options = { batchSize:1,intervalMs:1000,maxPasses:1 };
const connection = mongoose.connection;
let stage = 'dedicated test database', owned, worker;

async function fixture(offset) {
  const endsAt = new Date(edge+offset*SLOT_MS),startsAt = new Date(+endsAt-2*SLOT_MS);
  const links = { driverId:oid(),hostId:oid(),chargerId:oid(),vehicleId:oid(),pricePerKWhPaise:1000,powerKW:7.4 };
  await Charger.collection.insertOne({ _id:links.chargerId,hostId:links.hostId,status:'approved',
    availabilityStatus:'available',archivedAt:null,__v:0 });
  const b = await Booking.create({ ...links,startsAt,endsAt,status:'confirmed',revision:1,connector:'type2',
    responseDeadline:new Date(+startsAt-60000),idempotencyKey:hex(16) });
  await BookingSlot.insertMany(bookingSlots(startsAt,endsAt).map(time =>
    ({ bookingId:b._id,chargerId:b.chargerId,startsAt:time })));
  await ChargingSession.create({ ...links,bookingId:b._id,checkedInAt:startsAt,status:'checked_in' });
  return b._id;
}
async function verify(bookingId,released) {
  const b = await Booking.findById(bookingId).lean();
  const s = await ChargingSession.findOne({bookingId}).lean();
  assert.equal(b.status,released ? 'cancelled' : 'confirmed');
  assert.equal(b.revision,released ? 2 : 1);
  assert.equal(s.status,released ? 'cancelled' : 'checked_in');
  assert.equal(s.revision,released ? 1 : 0);
  assert.equal(await BookingSlot.countDocuments({bookingId}),released ? 0 : 2);
  assert.equal(await Receipt.countDocuments({_id:bookingId}),released ? 1 : 0);
  assert.equal(await NotificationOutbox.countDocuments({bookingId}),released ? 1 : 0);
  assert.equal((await Charger.findById(b.chargerId).lean()).availabilityStatus,'available');
}
async function waitFor(predicate) {
  const deadline = Date.now()+60000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('Worker wait expired');
    await sleep(10);
  }
}

try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI,/^mongodb(\+srv)?:\/\//);
  for (const key of flags) delete process.env[key];
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{
    dbName:name,autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:15000
  });
  const db = connection.db;
  assert.equal(db.databaseName,name);
  assert.match(name,/^wh_test_reconcile_[a-f0-9]{16}$/);
  const hello = await db.command({hello:1});
  assert.ok(hello.setName && hello.isWritablePrimary);
  assert.equal((await db.listCollections().toArray()).length,0);
  owned = db;
  for (const model of models) {
    await model.createCollection();
    await model.createIndexes();
  }
  await Dispute.collection.createIndex({ bookingId:1 });
  stage = 'activation and missing index';
  const failed = await fixture(-6), held = await fixture(-4), normal = await fixture(-2), future = await fixture(6);
  await Dispute.collection.insertOne({bookingId:held,kind:'report',reporterId:oid(),requestId:hex(16)});
  for (const missing of flags) {
    for (const key of flags) process.env[key] = 'true';
    delete process.env[missing];
    assert.throws(() => start(options),/disabled/);
  }
  for (const key of flags) process.env[key] = 'true';
  worker = start(options);
  assert.throws(() => start(options),/already running/);
  assert.deepEqual(await worker.done,{phase:'limit',passes:1,sweeps:0,scanErrors:1,released:0,held:0,skipped:0,failed:0});
  await verify(failed,false);
  assert.equal(await Receipt.countDocuments(),0);
  await Booking.collection.createIndex({...scanKey});
  console.log('PASS: Separate switches, one active worker, missing-index refusal and bounded exit');

  stage = 'page rotation and transactional retry';
  const create = NotificationOutbox.create;
  const indexes = Booking.collection.indexes;
  let preflights = 0, injected = false;
  const writes = [];
  try {
    NotificationOutbox.create = async function (docs,settings) {
      const result = await create.call(this,docs,settings);
      const id = String(docs[0].bookingId);
      writes.push(id);
      if (!injected && id === String(failed)) {
        injected = true;
        throw new Error('Synthetic private fault');
      }
      return result;
    };
    // Fail the next page before any booking transaction. Losing the prior cursor
    // would retry the first booking before the later healthy one.
    Booking.collection.indexes = async function (...args) {
      if (++preflights === 2) throw new Error('Synthetic index listing failure');
      return indexes.apply(this,args);
    };
    worker = start({...options,maxPasses:6});
    const result = await worker.done;
    assert.equal(preflights,6);
    assert.equal(injected,true);
    assert.deepEqual(writes,[String(failed),String(normal),String(failed)]);
    assert.deepEqual(result,{phase:'limit',passes:6,sweeps:2,scanErrors:1,released:2,held:2,skipped:0,failed:1});
  } finally {
    await worker.stop();
    NotificationOutbox.create = create;
    Booking.collection.indexes = indexes;
  }
  await verify(failed,true);
  await verify(normal,true);
  await verify(held,false);
  await verify(future,false);
  assert.equal(await NotificationOutbox.countDocuments(),2);
  assert.equal(await Receipt.countDocuments(),2);
  console.log('PASS: Two timed sweeps, cursor retention after scan failure, incident isolation, rollback and exact retry');

  stage = 'drain an in-flight reservation';
  const last = await fixture(-8);
  const resume = Promise.withResolvers();
  let paused = false;
  try {
    NotificationOutbox.create = async function (...args) {
      const result = await create.apply(this,args);
      paused = true;
      await resume.promise;
      return result;
    };
    worker = start({...options,maxPasses:5});
    await waitFor(() => paused || worker.status().phase !== 'scanning' && worker.status().phase !== 'starting');
    assert.ok(paused);
    const stopping = worker.stop();
    assert.equal(stopping,worker.stop());
    assert.throws(() => start(options),/already running/);
    let drained = false;
    stopping.then(() => { drained = true; });
    await sleep(10);
    assert.equal(drained,false);
    resume.resolve();
    const result = await stopping;
    assert.equal(result.phase,'stopped');
    assert.equal(result.passes,1);
    assert.equal(result.released,1);
  } finally {
    resume.resolve();
    await worker.stop();
    NotificationOutbox.create = create;
  }
  await verify(last,true);
  console.log('PASS: Repeated stop requests wait for the in-flight transaction without starting another page');

  stage = 'deactivation, immediate stop and clean restart';
  worker = start({...options,maxPasses:3});
  await waitFor(() => worker.status().phase === 'waiting' || worker.status().passes > 1);
  assert.equal(worker.status().passes,1);
  delete process.env[workerFlag];
  const disabled = await worker.done;
  assert.equal(disabled.phase,'disabled');
  assert.equal(disabled.passes,1);
  process.env[workerFlag] = 'true';
  worker = start(options);
  assert.equal((await worker.stop()).passes,0);
  worker = start(options);
  assert.deepEqual(await worker.done,{phase:'limit',passes:1,sweeps:1,scanErrors:0,released:0,held:1,skipped:0,failed:0});
  await verify(held,false);
  await verify(future,false);
  assert.equal(await Receipt.countDocuments(),3);
  assert.equal(await NotificationOutbox.countDocuments(),3);
  console.log('PASS: Runtime deactivation, stop before first scan, restart and no duplicate receipts');
} catch (error) {
  console.error('FAIL: Reconciliation worker at '+stage+' ('+error.name+')');
  process.exitCode = 1;
} finally {
  await worker?.stop();
  flags.forEach((key,i) => {
    if (previous[i] === undefined) delete process.env[key];
    else process.env[key] = previous[i];
  });
  try {
    if (owned) {
      assert.equal(owned,connection.db);
      assert.equal(owned.databaseName,name);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary worker database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only '+name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
