import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import sharp from 'sharp';
import Admin from '../src/models/admin.model.js';
import AdminSession from '../src/models/adminSession.model.js';
import AdminAuditLog from '../src/models/adminAuditLog.model.js';
import User from '../src/models/user.model.js';
import AuthSession from '../src/models/authSession.model.js';
import OtpChallenge from '../src/models/otpChallenge.model.js';
import HostOtpChallenge from '../src/models/hostOtpChallenge.model.js';
import PasswordReset from '../src/models/passwordReset.model.js';
import EmailChangeChallenge from '../src/models/emailChangeChallenge.model.js';
import Host from '../src/models/host.model.js';
import Charger from '../src/models/charger.model.js';
import Vehicle from '../src/models/vehicle.model.js';
import Booking from '../src/models/booking.model.js';
import BookingSlot from '../src/models/bookingSlot.model.js';
import ChargingSession from '../src/models/chargingSession.model.js';
import ChargingAuthorization from '../src/models/chargingAuthorization.model.js';
import MeterReading from '../src/models/meterReading.model.js';
import MeterEvidence from '../src/models/meterEvidence.model.js';
import NotificationOutbox from '../src/models/notificationOutbox.model.js';
import { newAdminToken,hashAdminToken } from '../src/utils/adminSecurity.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { bookingSlots,SLOT_MS } from '../src/utils/booking.js';
import { checkInCharging } from '../src/services/chargingCheckIn.service.js';
import { issueAuthorization,verifyAuthorization } from '../src/services/chargingAuthorization.service.js';
import { submitInitialReading,verifyInitialReading } from '../src/services/chargingInitialMeter.service.js';

const models = [Admin,AdminSession,AdminAuditLog,User,AuthSession,OtpChallenge,HostOtpChallenge,
  PasswordReset,EmailChangeChallenge,Host,Charger,Vehicle,Booking,BookingSlot,ChargingSession,
  ChargingAuthorization,MeterReading,MeterEvidence,NotificationOutbox];
const oid = () => new mongoose.Types.ObjectId();
const hex = n => randomBytes(n).toString('hex');
const name = 'wh_test_race_'+hex(10);
const key = randomBytes(32);
const adminId = oid(), loginId = oid(), token = newAdminToken();
const customerOrigin = 'http://127.0.0.1:5188', adminOrigin = 'http://127.0.0.1:5174';
const connection = mongoose.connection;
let owned,server,base,picture,sequence = 0,stage = 'test database gate';

async function request(path,bearer,body,admin=false) {
  const response = await fetch(base+path,{
    method:body === undefined ? 'GET' : admin ? 'PATCH' : 'POST',
    headers:{ Authorization:'Bearer '+bearer,Origin:admin ? adminOrigin : customerOrigin,
      ...(body === undefined ? {} : { 'Content-Type':'application/json' }) },
    body:body === undefined ? undefined : JSON.stringify(body),
    signal:AbortSignal.timeout(55000),redirect:'error'
  });
  assert.equal(response.headers.get('cache-control'),'no-store');
  const text = await response.text();
  assert.ok(!text.includes(bearer) && !text.includes('forced failure'));
  const result = JSON.parse(text);
  assert.equal(result.success,response.ok);
  if (response.status === 500) assert.equal(result.message,'Internal server error');
  return { status:response.status,data:result.data };
}

async function account(role,now) {
  const userId = oid(), sessionId = oid(), n = ++sequence;
  await User.collection.insertOne({ _id:userId,role,accountStatus:'active',emailVerifiedAt:now,
    email:'race'+n+'@example.test',phone:String(9000000000+n),name:'Test participant',
    passwordHash:'fixture',createdAt:now,updatedAt:now,__v:0 });
  await AuthSession.collection.insertOne({ _id:sessionId,userId,revokedAt:null,
    expiresAt:new Date(+now+3600000),refreshTokenHash:hex(32),__v:0 });
  return { userId:String(userId),sessionId:String(sessionId),scope:'account' };
}
const bearer = user => generateAccessToken(user.userId,true,user.sessionId);
async function ready(scope) {
  const now = new Date(), host = oid(), charger = oid(), vehicle = oid();
  const driver = await account('driver',now), owner = await account('verified_host',now);
  await Host.collection.insertOne({ _id:host,userId:new mongoose.Types.ObjectId(owner.userId),status:'approved',__v:0 });
  await Charger.collection.insertOne({ _id:charger,hostId:host,status:'approved',archivedAt:null,
    availabilityStatus:'available',acceptScheduledBookings:true,locationVerified:true,
    locationVerifiedAt:now,locationConfirmedAt:now,confirmsSafeAccess:true,updatedAt:now,
    location:{ type:'Point',coordinates:[79,21] },connectorTypes:['type2'],powerKW:7.4,pricePerKWhPaise:1000,__v:0 });
  await Vehicle.collection.insertOne({ _id:vehicle,userId:new mongoose.Types.ObjectId(driver.userId),
    archivedAt:null,connectorTypes:['type2'],__v:0 });
  const startsAt = new Date(Math.floor(+now/SLOT_MS)*SLOT_MS);
  const endsAt = new Date(+startsAt+2*SLOT_MS);
  const booking = await Booking.create({ driverId:driver.userId,hostId:host,chargerId:charger,
    vehicleId:vehicle,connector:'type2',status:'confirmed',startsAt,endsAt,
    responseDeadline:new Date(+startsAt-60000),pricePerKWhPaise:1000,powerKW:7.4,revision:1,idempotencyKey:hex(16) });
  const bookingId = booking._id;
  await BookingSlot.insertMany(bookingSlots(startsAt,endsAt).map(time => ({ bookingId,chargerId:charger,startsAt:time })));
  const checked = await checkInCharging(driver,String(bookingId),{ revision:1 });
  const issued = await issueAuthorization(driver,checked.id,checked.revision,key);
  await verifyAuthorization(owner,checked.id,issued.revision,issued.token,key);
  const reading = await submitInitialReading(owner,checked.id,issued.revision,1450200,picture);
  const verified = await verifyInitialReading(driver,checked.id,issued.revision,reading.readingId,reading.digest,true);
  const sessionId = new mongoose.Types.ObjectId(checked.id);
  const revision = verified.revision;
  const target = scope === 'driver' ? driver : owner;
  const reason = 'Synthetic suspension safety check';
  const expectedUpdatedAt = now.toISOString();
  const adminPath = '/admin/operations/'+(scope === 'charger' ? 'chargers/'+charger+'/review' :
    'users/'+target.userId+'/'+(scope === 'host' ? 'host-status' : 'status'));
  const body = scope === 'charger' ? { action:'suspend',reason,expectedUpdatedAt } :
    { status:'suspended',reason,expectedUpdatedAt };
  const start = () => request('/charging-sessions/'+sessionId+'/start',bearer(owner),{ revision });
  const suspend = () => request(adminPath,token,body,true);
  const suspendCurrent = async () => {
    // Retry against the current timestamp too. A stale-revision rejection alone
    // cannot prove that the occupied charger is protected.
    const doc = scope === 'charger' ? await Charger.findById(charger).lean() :
      await User.findById(target.userId).lean();
    return request(adminPath,token,{ ...body,expectedUpdatedAt:doc.updatedAt.toISOString() },true);
  };
  const recover = user => request('/charging-sessions/by-booking/'+bookingId,bearer(user));
  const evidence = async () => Promise.all([
    ChargingAuthorization.collection.findOne({ _id:sessionId }),
    MeterEvidence.collection.find({ sessionId }).toArray(),MeterReading.collection.find({ sessionId }).toArray()
  ]);
  const original = await evidence();
  assert.ok(Number.isSafeInteger(original[0].consumedAt));
  assert.equal(original[1].length,1);
  assert.equal(original[2].length,1);
  assert.equal(original[2][0].verificationStatus,'verified');
  const slots = await BookingSlot.collection.find({ bookingId }).sort({ startsAt:1 }).toArray();
  assert.equal(slots.length,2);
  return { scope,driver,owner,charger,bookingId,sessionId,revision,slots,start,suspend,suspendCurrent,recover,evidence,original };
}

// In a dedicated process only, pause the losing transaction after its own first
// read. The winner commits before we release it. No delays decide the outcome.
async function overlap(collection,loser,winner) {
  const original = collection.findOne;
  const arrived = Promise.withResolvers(), release = Promise.withResolvers();
  let reads = 0;
  collection.findOne = async function(...args) {
    const doc = await original.apply(this,args);
    if (args[1]?.session?.inTransaction() && ++reads === 1) {
      arrived.resolve();
      await release.promise;
    }
    return doc;
  };
  let pending;
  try {
    pending = loser();
    await Promise.race([arrived.promise,pending.then(r => { throw new Error('Early HTTP '+r.status); })]);
    const result = await winner();
    release.resolve();
    const rejected = await pending;
    assert.equal(result.status,200);
    assert.equal(rejected.status,409);
    assert.ok(reads >= 2,'Expected transaction retry with a fresh snapshot');
  } finally {
    release.resolve();
    collection.findOne = original;
    if (pending) await Promise.allSettled([pending]);
  }
}

async function snapshot() {
  return Promise.all(models.map(model => model.collection.find({}).sort({ _id:1 }).toArray()));
}

// Fail after the service callback has completed its actual writes, but before
// MongoDB commits. Read inside the transaction to prove we reached that point.
async function forceRollback(f,start) {
  const before = await snapshot();
  const transaction = connection.transaction;
  let observed = false;
  connection.transaction = function(work,options) {
    return transaction.call(this,async session => {
      await work(session);
      const expected = start ? 'in_progress' : 'cancelled';
      const booking = await Booking.collection.findOne({ _id:f.bookingId },{ session });
      const charging = await ChargingSession.collection.findOne({ _id:f.sessionId },{ session });
      assert.equal(booking.status,expected);
      assert.equal(charging.status,expected);
      if (!start && f.scope !== 'charger') {
        const user = f.scope === 'host' ? f.owner : f.driver;
        const record = await AuthSession.collection.findOne({ _id:new mongoose.Types.ObjectId(user.sessionId) },{ session });
        assert.ok(record.revokedAt instanceof Date);
      }
      if (start) {
        const charger = await Charger.collection.findOne({ _id:f.charger },{ session });
        assert.equal(charger.availabilityStatus,'occupied');
      } else {
        assert.equal(await BookingSlot.collection.countDocuments({ bookingId:f.bookingId },{ session }),0);
        assert.equal(await NotificationOutbox.collection.countDocuments({ bookingId:f.bookingId },{ session }),1);
        assert.equal(await AdminAuditLog.collection.countDocuments({ targetId:{ $in:targets(f) } },{ session }),
          f.scope === 'host' ? 2 : 1);
      }
      observed = true;
      throw new Error('forced failure');
    },options);
  };
  try {
    const response = await (start ? f.start() : f.suspend());
    assert.ok(observed,'Expected post-write failure hook');
    assert.equal(response.status,500);
  } finally { connection.transaction = transaction; }
  assert.deepEqual(await snapshot(),before);
}

const targets = f => [f.charger,...[f.driver,f.owner].map(u => new mongoose.Types.ObjectId(u.userId))];
async function outcome(f,started) {
  const booking = await Booking.findById(f.bookingId).lean();
  const charging = await ChargingSession.findById(f.sessionId).lean();
  const charger = await Charger.findById(f.charger).lean();
  const expected = started ? 'in_progress' : 'cancelled';
  const blocked = !started && f.scope !== 'driver';
  assert.equal(booking.status,expected);
  assert.equal(booking.revision,2);
  assert.equal(charging.status,expected);
  assert.equal(charging.revision,f.revision+1);
  assert.equal(charging.startedAt instanceof Date,started);
  assert.equal(charger.status,blocked ? 'suspended' : 'approved');
  assert.equal(charger.availabilityStatus,started ? 'occupied' : blocked ? 'offline' : 'available');
  assert.equal(charger.locationVerified,!blocked);
  assert.equal(charger.acceptScheduledBookings,!blocked);
  assert.deepEqual(await BookingSlot.collection.find({ bookingId:f.bookingId }).sort({ startsAt:1 }).toArray(),
    started ? f.slots : []);
  assert.deepEqual(await f.evidence(),f.original);
  const actions = [];
  if (blocked) actions.push('charger.suspend:'+f.charger);
  for (const [scope,user] of [['driver',f.driver],['host',f.owner]]) {
    const suspended = !started && scope === f.scope;
    if (suspended) actions.push((scope === 'host' ? 'host' : 'user')+'.suspend:'+user.userId);
    const account = await User.findById(user.userId).lean();
    const login = await AuthSession.findById(user.sessionId).lean();
    assert.equal(account.accountStatus,suspended ? 'suspended' : 'active');
    assert.equal(login.revokedAt instanceof Date,suspended);
    const result = await f.recover(user);
    assert.equal(result.status,suspended ? 401 : 200);
    if (!suspended) {
      assert.equal(result.data.booking.status,expected);
      assert.equal(result.data.session.status,expected);
      const allowed = started ? ['stop','progress'] : [];
      if (started && scope === 'host') allowed.push('submit_intermediate');
      assert.equal(result.data.role,scope);
      assert.deepEqual(result.data.actions,allowed);
      assert.equal(result.data.pendingReading,null);
      assert.equal(result.data.authorization,null);
    }
  }
  const audits = await AdminAuditLog.find({ targetId:{ $in:targets(f) } }).lean();
  assert.deepEqual(audits.map(r => r.action+':'+r.targetId).sort(),actions.sort());
  assert.ok(audits.every(r => r.adminId.equals(adminId) && r.sessionId.equals(loginId)));
  const events = await NotificationOutbox.find({ bookingId:f.bookingId }).lean();
  assert.equal(events.length,started ? 0 : 1);
  if (!started) {
    assert.equal(String(booking.safetyCancelledBy),String(adminId));
    assert.equal(events[0]._id,String(f.bookingId)+':2');
    assert.equal(events[0].bookingStatus,'cancelled');
    assert.equal(events[0].state,'pending');
    assert.equal(events[0].revision,booking.revision);
    assert.ok(events[0].driverId.equals(booking.driverId) && events[0].hostId.equals(booking.hostId));
  } else assert.ok(booking.safetyCancelledBy == null);
}

const flags = {
  JWT_ACCESS_SECRET:hex(32),CHARGING_AUTH_TEST_KEY:key.toString('hex'),
  CORS_ORIGINS:customerOrigin+','+adminOrigin,ADMIN_ORIGIN:adminOrigin,
  BOOKING_API_TEST_ENABLED:'true',CHARGING_API_TEST_ENABLED:'true',ADMIN_AUTH_ENABLED:'true'
};
const previous = Object.fromEntries(Object.keys(flags).map(k => [k,process.env[k]]));
try {
  assert.equal(process.env.NODE_ENV,'development');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI,/^mongodb(\+srv)?:\/\//);
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{
    dbName:name,autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:15000
  });
  const db = connection.db;
  assert.match(name,/^wh_test_race_[a-f0-9]{20}$/);
  assert.equal(db.databaseName,name);
  const hello = await db.command({ hello:1 });
  assert.ok(hello.setName || hello.msg === 'isdbgrid');
  assert.equal((await db.listCollections({},{ nameOnly:true }).toArray()).length,0);
  owned = db;
  stage = 'indexes and application setup';
  for (const model of models) {
    await model.createCollection();
    await model.createIndexes();
  }
  await Admin.collection.insertOne({ _id:adminId,name:'Synthetic safety reviewer',
    email:'reviewer@example.test',role:'super_admin',status:'active' });
  await AdminSession.collection.insertOne({ _id:loginId,adminId,tokenHash:hashAdminToken(token),
    revokedAt:null,expiresAt:new Date(Date.now()+3600000) });
  picture = await sharp({ create:{ width:32,height:24,channels:3,background:'#38e88a' } }).jpeg().toBuffer();
  Object.assign(process.env,flags);
  const { default:app } = await import('../src/app.js');
  server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  base = 'http://127.0.0.1:'+server.address().port+'/api/v1';
  for (const scope of ['driver','host','charger']) {
    for (const order of ['suspension','start','simultaneous']) {
      stage = scope+' / '+order+' / ready fixture';
      const f = await ready(scope);
      if (order === 'suspension') {
        stage = scope+' / post-write suspension rollback';
        await forceRollback(f,false);
        console.log('PASS: '+scope+' suspension rollback');
      } else if (scope === 'driver' && order === 'start') {
        stage = 'post-write start rollback';
        await forceRollback(f,true);
        console.log('PASS: Post-write start rollback');
      }
      stage = scope+' / '+order+' / race';
      let started = order === 'start';
      if (order === 'suspension') {
        await overlap(ChargingSession.collection,f.start,f.suspend);
      } else if (order === 'start') {
        await overlap(Admin.collection,f.suspend,f.start);
      } else {
        const results = await Promise.allSettled([f.start(),f.suspend()]);
        for (const result of results) if (result.status === 'rejected') throw result.reason;
        const [startCode,suspendCode] = results.map(r => r.value.status);
        started = startCode === 200;
        assert.equal(suspendCode,started ? 409 : 200);
        // A host suspension can revoke the login before the start request authenticates.
        if (!started) assert.ok(startCode === 409 || (scope === 'host' && startCode === 401));
      }
      stage = scope+' / '+order+' / retry and persisted outcome';
      assert.equal((await f.start()).status,!started && scope === 'host' ? 401 : 409);
      assert.equal((await f.suspendCurrent()).status,409);
      await outcome(f,started);
      console.log('PASS: '+scope+' / '+order+' / '+(started ? 'occupied and protected' : 'cancelled and released'));
    }
  }
  console.log('PASS: Nine charging and suspension races, four forced rollbacks and participant recovery');
} catch (error) {
  const line = /verify-charging-suspension-db\.mjs:(\d+)/.exec(error?.stack ?? '')?.[1];
  const mismatch = Number.isInteger(error?.actual) && Number.isInteger(error?.expected)
    ? ' expected='+error.expected+' actual='+error.actual : '';
  console.error('FAIL: Charging safety at '+stage+(line ? ' line '+line : '')+mismatch);
  process.exitCode = 1;
} finally {
  if (server?.listening) {
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await closed;
  }
  for (const [k,value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[k];
    else process.env[k] = value;
  }
  try {
    if (owned) {
      assert.equal(owned,connection.db);
      assert.equal(owned.databaseName,name);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary charging safety database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only '+name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
