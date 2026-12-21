import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import Booking from '../src/models/booking.model.js';
import BookingSlot from '../src/models/bookingSlot.model.js';
import Charger from '../src/models/charger.model.js';
import ChargingSession from '../src/models/chargingSession.model.js';
import MeterReading from '../src/models/meterReading.model.js';
import MeterEvidence from '../src/models/meterEvidence.model.js';
import NotificationOutbox from '../src/models/notificationOutbox.model.js';
import { Dispute, DisputeEvent } from '../src/models/dispute.model.js';
import Receipt from '../src/models/bookingReconciliation.model.js';
import { SLOT_MS, bookingSlots } from '../src/utils/booking.js';
import { scanKey } from '../src/utils/bookingReconciliation.js';
import { reconcileEndedBookings } from '../src/services/bookingReconciliation.service.js';
import { openTestCase, getTestCaseReceipt } from '../src/services/disputeIntake.service.js';

const oid = () => new mongoose.Types.ObjectId();
const hex = n => randomBytes(n).toString('hex');
const name = 'wh_test_reconcile_' + hex(8);
const flags = ['DISPUTES_TEST_ENABLED','BOOKING_RECONCILIATION_TEST_ENABLED','INCIDENT_RECONCILIATION_TEST_ENABLED'];
const previous = flags.map(key => process.env[key]);
const models = [Booking,BookingSlot,Charger,ChargingSession,MeterReading,MeterEvidence,
  NotificationOutbox,Dispute,DisputeEvent,Receipt];
const scan = () => reconcileEndedBookings({ limit:1 });
const denied = code => error => error.status === code;
const connection = mongoose.connection;
let owned, stage = 'disposable database gate';
let end = Math.floor(Date.now()/SLOT_MS)*SLOT_MS;

async function account(role) {
  const userId = oid(), sessionId = oid();
  await owned.collection('users').insertOne({ _id:userId,role,accountStatus:'active',emailVerifiedAt:new Date(),__v:0 });
  await owned.collection('authSessions').insertOne({ _id:sessionId,userId,revokedAt:null,
    expiresAt:new Date(Date.now()+1800000),__v:0 });
  return { scope:'account',userId:String(userId),sessionId:String(sessionId) };
}

async function fixture(category,role) {
  // Each scenario owns the oldest candidate. New scans of one row target it first.
  end -= 3*SLOT_MS;
  const startsAt = new Date(end-2*SLOT_MS),endsAt = new Date(end);
  const driver = await account('driver'),host = await account('verified_host');
  const links = { driverId:new mongoose.Types.ObjectId(driver.userId),hostId:oid(),vehicleId:oid(),
    chargerId:oid(),powerKW:7.4,pricePerKWhPaise:1000 };
  await owned.collection('hosts').insertOne({ _id:links.hostId,userId:new mongoose.Types.ObjectId(host.userId),
    status:'approved',__v:0 });
  await Charger.collection.insertOne({ _id:links.chargerId,hostId:links.hostId,status:'approved',
    availabilityStatus:'available',archivedAt:null,__v:0 });
  const b = await Booking.create({ ...links,startsAt,endsAt,revision:1,status:'confirmed',connector:'type2',
    responseDeadline:new Date(+startsAt-60000),idempotencyKey:hex(16) });
  const bookingId = b._id;
  await BookingSlot.insertMany(bookingSlots(startsAt,endsAt).map(time => ({
    bookingId,chargerId:b.chargerId,startsAt:time
  })));
  const s = await ChargingSession.create({ ...links,bookingId,status:'checked_in',revision:0,checkedInAt:startsAt });
  const auth = role === 'host' ? host : driver, other = role === 'host' ? driver : host;
  const body = { category,description:'Synthetic private incident',requestId:hex(16) };
  const open = () => openTestCase(auth,String(bookingId),body);
  return { bookingId,auth,other,body,open,s,b };
}

async function check(f,receipt,held) {
  const { bookingId,auth,other,open,body,s,b } = f;
  const query = { bookingId };
  const row = await Booking.findById(bookingId).lean();
  const session = await ChargingSession.findById(s._id).lean();
  assert.equal(row.status,held ? 'confirmed' : 'cancelled');
  assert.equal(row.revision,held ? 1 : 2);
  assert.equal(row.__v,held ? 1 : 0);
  assert.equal(session.status,held ? 'checked_in' : 'cancelled');
  assert.equal(session.revision,held ? 0 : 1);
  assert.equal(await BookingSlot.countDocuments(query),held ? 2 : 0);
  if (held) {
    assert.deepEqual(row,{...b.toObject(),__v:1});
    assert.deepEqual(session,s.toObject());
    const slots = await BookingSlot.find(query).sort({ startsAt:1 }).lean();
    assert.deepEqual(slots.map(slot => slot.startsAt),bookingSlots(b.startsAt,b.endsAt));
    assert.ok(slots.every(slot => slot.chargerId.equals(b.chargerId)));
  }
  assert.equal(await Receipt.countDocuments({_id:bookingId}),held ? 0 : 1);
  assert.equal(await NotificationOutbox.countDocuments(query),held ? 0 : 1);
  assert.equal((await Charger.findById(b.chargerId).lean()).availabilityStatus,'available');
  assert.equal(receipt.replayed,false);
  assert.equal(receipt.category,body.category);
  assert.deepEqual(Object.keys(receipt).sort(),['category','createdAt','id','kind','replayed','status']);
  const { replayed,...publicReceipt } = receipt;
  assert.deepEqual(await getTestCaseReceipt(auth,receipt.id),publicReceipt);
  await assert.rejects(getTestCaseReceipt(other,receipt.id),denied(404));
  assert.deepEqual(await open(),{ ...receipt,replayed:true });
  assert.deepEqual(await Booking.findById(bookingId).lean(),row);
  assert.equal(await Dispute.countDocuments(query),1);
  assert.equal(await DisputeEvent.countDocuments({caseId:receipt.id,action:'opened',revision:1,actorId:auth.userId}),1);
}

// In this isolated process, pause immediately before the worker writes a booking.
// The real case transaction commits after the worker already saw an empty case list.
async function caseWins(f) {
  const update = Booking.updateOne;
  let receipt,attempted = false;
  try {
    Booking.updateOne = async function (...args) {
      if (!attempted) {
        attempted = true;
        assert.equal(String(args[0]._id),String(f.bookingId));
        receipt = await f.open();
      }
      return update.apply(this,args);
    };
    const result = await scan();
    assert.ok(attempted && receipt);
    assert.equal(result.held,1);
    assert.equal(result.failed+result.released,0);
  } finally { Booking.updateOne = update; }
  await check(f,receipt,true);
}

// Pause the opening transaction after its first reads. Reconciliation commits
// before case intake reaches the booking write. The retry must allow a late report.
async function releaseWins(f) {
  const find = Dispute.findOne;
  let receipt,reads = 0,release;
  try {
    Dispute.findOne = function (...args) {
      const query = find.apply(this,args);
      if (args[0]?.requestId !== f.body.requestId) return query;
      const exec = query.exec;
      query.exec = async function (...params) {
        const row = await exec.apply(this,params);
        if (++reads === 1) release = await scan();
        return row;
      };
      return query;
    };
    receipt = await f.open();
    assert.equal(release.released,1);
    assert.ok(reads >= 2);
  } finally { Dispute.findOne = find; }
  await check(f,receipt,false);
}

async function snapshot() {
  const state = [];
  for (const collection of [...models.map(m => m.collection.name),'users','authSessions','hosts']) {
    state.push(await owned.collection(collection).find({}).sort({_id:1}).toArray());
  }
  return state;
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
  await Dispute.collection.createIndex({bookingId:1});
  await Booking.collection.createIndex({...scanKey});
  stage = 'activation and participant isolation';
  const f = await fixture('safety','driver');
  const stranger = await account('driver');
  const baseline = await snapshot();
  for (const missing of flags) {
    for (const key of flags) process.env[key] = 'true';
    delete process.env[missing];
    await assert.rejects(f.open(),denied(503));
  }
  for (const key of flags) process.env[key] = 'true';
  await assert.rejects(openTestCase(stranger,String(f.bookingId),f.body),denied(404));
  await assert.rejects(openTestCase(f.auth,String(f.bookingId),{...f.body,category:'billing'}),denied(409));
  assert.deepEqual(await snapshot(),baseline);
  console.log('PASS: Joint activation, unrelated account and ineligible billing denial without writes');

  stage = 'late case commit after empty incident read';
  await caseWins(f);
  await caseWins(await fixture('booking','host'));
  console.log('PASS: Driver safety report and host dispute win stale scans, keeping sessions and slots intact');

  stage = 'reconciliation commits during intake';
  await releaseWins(await fixture('charger_access','host'));
  await releaseWins(await fixture('booking','driver'));
  console.log('PASS: Release-first retries retain private reports without reopening bookings or duplicating events');

  stage = 'forced rollback and runtime shutdown';
  const failure = await fixture('safety','host');
  const before = await snapshot();
  const create = DisputeEvent.create;
  for (const shutdown of [false,true]) {
    let reached = false;
    try {
      DisputeEvent.create = async function (...args) {
        const result = await create.apply(this,args);
        reached = true;
        if (!shutdown) throw new Error('Simulated post-event failure');
        delete process.env.INCIDENT_RECONCILIATION_TEST_ENABLED;
        return result;
      };
      await assert.rejects(failure.open(),denied(503));
      assert.ok(reached);
    } finally {
      DisputeEvent.create = create;
      process.env.INCIDENT_RECONCILIATION_TEST_ENABLED = 'true';
    }
    assert.deepEqual(await snapshot(),before);
  }
  assert.equal((await scan()).released,1);
  await check(failure,await failure.open(),false);
  console.log('PASS: Post-event failure and runtime deactivation roll back case, event and booking version');

  stage = 'simultaneous operations';
  for (const role of ['driver','host']) {
    const parallel = await fixture('conduct',role);
    const [receipt,result] = await Promise.all([parallel.open(),scan()]);
    assert.equal(result.released+result.held,1);
    assert.equal(result.failed+result.skipped,0);
    await check(parallel,receipt,result.held === 1);
  }
  assert.equal(await Dispute.countDocuments(),7);
  assert.equal(await DisputeEvent.countDocuments(),7);
  console.log('PASS: Concurrent participant reports, seven private cases, exact retries and seven opening events');
} catch (error) {
  console.error('FAIL: Incident reconciliation at '+stage+' ('+error.name+')');
  process.exitCode = 1;
} finally {
  flags.forEach((key,index) => {
    if (previous[index] === undefined) delete process.env[key];
    else process.env[key] = previous[index];
  });
  try {
    if (owned) {
      assert.equal(owned,connection.db);
      assert.equal(owned.databaseName,name);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary incident reconciliation database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only '+name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
