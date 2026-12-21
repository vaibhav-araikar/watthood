import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import Booking from '../src/models/booking.model.js';
import BookingSlot from '../src/models/bookingSlot.model.js';
import User from '../src/models/user.model.js';
import AuthSession from '../src/models/authSession.model.js';
import Host from '../src/models/host.model.js';
import Charger from '../src/models/charger.model.js';
import Vehicle from '../src/models/vehicle.model.js';
import ChargingSession from '../src/models/chargingSession.model.js';
import ChargingAuthorization from '../src/models/chargingAuthorization.model.js';
import MeterReading from '../src/models/meterReading.model.js';
import MeterEvidence from '../src/models/meterEvidence.model.js';
import BookingLocationAccess from '../src/models/bookingLocationAccess.model.js';
import Notification from '../src/models/notification.model.js';
import NotificationPreference from '../src/models/notificationPreference.model.js';
import NotificationOutbox from '../src/models/notificationOutbox.model.js';
import Receipt from '../src/models/bookingReconciliation.model.js';
import { Dispute, DisputeEvent } from '../src/models/dispute.model.js';
import { SLOT_MS, bookingSlots } from '../src/utils/booking.js';
import { scanKey, reason } from '../src/utils/bookingReconciliation.js';
import { generateAccessToken } from '../src/utils/jwt.js';
import { openTestCase } from '../src/services/disputeIntake.service.js';
import { processBookingNotifications as deliver } from '../src/services/notificationDelivery.service.js';
import { startTestReconciliationWorker as start } from '../src/services/reconciliationWorker.service.js';
import { parseNotificationPage, parseCount, notificationText, notificationLink } from '../../frontend/src/utils/notificationCenter.js';
import { parseDetails, parseLocation, canReveal, canCancel } from '../../frontend/src/utils/bookingDetails.js';
import { parseHostPage, hostActions, hostHistoryParams } from '../../frontend/src/utils/hostBookings.js';
import { parseDriverRecovery } from '../../frontend/src/utils/driverCharging.js';
import { parseHostRecovery } from '../../frontend/src/utils/hostCharging.js';

const oid = () => new mongoose.Types.ObjectId();
const hex = n => randomBytes(n).toString('hex');
const name = 'wh_test_reconcile_'+hex(8);
const origin = 'http://127.0.0.1:5188';
const models = [Booking,BookingSlot,User,AuthSession,Host,Charger,Vehicle,ChargingSession,
  ChargingAuthorization,MeterReading,MeterEvidence,BookingLocationAccess,Notification,
  NotificationPreference,NotificationOutbox,Receipt,Dispute,DisputeEvent];
const switches = ['BOOKING_RECONCILIATION_TEST_ENABLED','RECONCILIATION_WORKER_TEST_ENABLED',
  'DISPUTES_TEST_ENABLED','INCIDENT_RECONCILIATION_TEST_ENABLED'];
const keys = [...switches,'NODE_ENV','JWT_ACCESS_SECRET','CHARGING_AUTH_TEST_KEY','CORS_ORIGINS',
  'ADMIN_AUTH_ENABLED','BOOKING_API_TEST_ENABLED','CHARGING_API_TEST_ENABLED'];
const previous = new Map(keys.map(key => [key,process.env[key]]));
const edge = Math.floor(Date.now()/SLOT_MS)*SLOT_MS;
const hostId = oid(), chargerId = oid();
const address = 'Synthetic private charging address '+hex(6);
const incident = 'Synthetic private report '+hex(6);
const privateValues = [name,reason,incident,String(hostId)];
let stage = 'isolated database',owned,server,base,worker;

async function account(role,n) {
  const userId = oid(), sessionId = oid();
  await User.collection.insertOne({ _id:userId,role,accountStatus:'active',emailVerifiedAt:new Date(),
    email:'journey'+n+'@example.test',phone:'910000000'+n,name:'Synthetic participant',passwordHash:'fixture',__v:0 });
  await AuthSession.collection.insertOne({ _id:sessionId,userId,revokedAt:null,
    expiresAt:new Date(Date.now()+1800000),refreshTokenHash:hex(32),__v:0 });
  privateValues.push(String(userId),String(sessionId));
  return { scope:'account',userId:String(userId),sessionId:String(sessionId) };
}

async function booking(actor,offset,checkedIn) {
  const endsAt = new Date(edge+offset*SLOT_MS),startsAt = new Date(+endsAt-2*SLOT_MS);
  const links = { driverId:new mongoose.Types.ObjectId(actor.userId),hostId,chargerId,
    vehicleId:oid(),pricePerKWhPaise:1000,powerKW:7.4 };
  await Vehicle.collection.insertOne({ _id:links.vehicleId,userId:links.driverId,
    archivedAt:null,connectorTypes:['type2'],__v:0 });
  const b = await Booking.create({ ...links,startsAt,endsAt,connector:'type2',status:'confirmed',revision:1,
    responseDeadline:new Date(+startsAt-60000),idempotencyKey:hex(16) });
  privateValues.push(b.idempotencyKey);
  await BookingSlot.insertMany(bookingSlots(startsAt,endsAt).map(time => ({
    bookingId:b._id,chargerId,startsAt:time
  })));
  const s = checkedIn ? await ChargingSession.create({ ...links,bookingId:b._id,
    checkedInAt:startsAt,status:'checked_in',revision:0 }) : null;
  return { id:String(b._id),session:s?.id ?? null };
}

async function call(actor,path,status=200,method='GET',body) {
  const token = actor && generateAccessToken(actor.userId,true,actor.sessionId);
  const response = await fetch(base+path,{ method,redirect:'error',signal:AbortSignal.timeout(60000),
    headers:{ Origin:origin,...(actor && { Authorization:'Bearer '+token }),
      ...(body && { 'Content-Type':'application/json' }) },body:body && JSON.stringify(body) });
  const text = await response.text();
  assert.equal(response.status,status);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.match(response.headers.get('content-type'),/^application\/json/);
  for (const value of privateValues) assert.ok(!text.includes(value));
  if (token) assert.ok(!text.includes(token));
  if (!(status === 200 && path.endsWith('/location'))) {
    assert.ok(!text.includes(address));
    assert.doesNotMatch(text,/"(coordinates|address|addressLine1|location|phone|email|evidenceId|requestId|description|idempotencyKey|token|digest|reporterId)"\s*:/i);
  }
  const envelope = JSON.parse(text);
  assert.equal(envelope.success,status === 200);
  return envelope.data;
}

async function inbox(actor,expected) {
  const response = await call(actor,'/notifications');
  const page = parseNotificationPage(response);
  assert.equal(page.nextCursor,null);
  assert.equal(page.notifications.length,expected);
  for (const row of response.notifications) {
    assert.deepEqual(Object.keys(row).sort(),['audience','bookingId','bookingStatus','createdAt','id','readAt']);
    assert.equal(row.bookingStatus,'cancelled');
    assert.deepEqual(notificationText(row),{title:'Booking cancelled',description:'The charging reservation was cancelled.'});
  }
  return page.notifications;
}
const unread = async actor => parseCount(await call(actor,'/notifications/unread-count'));
const recovery = id => '/charging-sessions/by-booking/'+id;
async function terminal(actor,role,fixture) {
  const data = await call(actor,recovery(fixture.id));
  assert.equal(data.role,role);
  assert.equal(data.booking.status,'cancelled');
  assert.equal(data.booking.revision,2);
  assert.deepEqual(data.actions,[]);
  assert.equal(data.authorization,null);
  assert.equal(data.pendingReading,null);
  const parse = role === 'driver' ? parseDriverRecovery : parseHostRecovery;
  const view = parse(data,fixture.id);
  assert.deepEqual(view.actions,[]);
  if (!fixture.session) return assert.equal(view.session,null);
  assert.equal(view.session.id,fixture.session);
  assert.equal(view.session.status,'cancelled');
  assert.equal(view.session.revision,1);
  assert.equal(view.session.energyConsumedWh,null);
  assert.equal(view.session.electricityCostPaise,null);
}

try {
  assert.equal(process.env.NODE_ENV,'test');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI,/^mongodb(\+srv)?:\/\//);
  for (const key of keys) if (key !== 'NODE_ENV') delete process.env[key];
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{
    dbName:name,autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:15000
  });
  const db = mongoose.connection.db;
  assert.equal(db.databaseName,name);
  assert.match(name,/^wh_test_reconcile_[a-f0-9]{16}$/);
  const hello = await db.command({hello:1});
  assert.ok(hello.setName && hello.isWritablePrimary);
  assert.equal((await db.listCollections().toArray()).length,0);
  owned = db;
  stage = 'fixtures and required indexes';
  for (const model of models) {
    await model.createCollection();
    await model.createIndexes();
  }
  await Booking.collection.createIndex({...scanKey});
  await Dispute.collection.createIndex({bookingId:1});
  const driver = await account('driver',1),owner = await account('verified_host',2);
  const muted = await account('driver',3),outsider = await account('driver',4);
  await NotificationPreference.create({userId:muted.userId,categories:{bookingUpdates:false}});
  await Host.collection.insertOne({_id:hostId,userId:new mongoose.Types.ObjectId(owner.userId),status:'approved',__v:0});
  const now = new Date();
  await Charger.collection.insertOne({_id:chargerId,hostId,status:'approved',archivedAt:null,
    availabilityStatus:'available',acceptScheduledBookings:true,locationVerified:true,locationVerifiedAt:now,
    locationConfirmedAt:now,confirmsSafeAccess:true,location:{type:'Point',coordinates:[79,21]},
    address:{addressLine1:address,city:'Nagpur',state:'Maharashtra',country:'India',postalCode:'440001'},
    connectorTypes:['type2'],powerKW:7.4,pricePerKWhPaise:1000,__v:0});
  const primary = await booking(driver,-8,true),unstarted = await booking(muted,-5,false);
  const held = await booking(driver,-2,true),upcoming = await booking(driver,6,false);
  for (const key of switches) process.env[key] = 'true';
  const report = await openTestCase(driver,held.id,{category:'safety',description:incident,requestId:hex(16)});
  privateValues.push(report.id);
  stage = 'joint worker and replay';
  for (const released of [2,0]) {
    worker = start({maxPasses:1,batchSize:10});
    assert.deepEqual(await worker.done,{ phase:'limit',passes:1,sweeps:1,scanErrors:0,
      released,held:1,skipped:0,failed:0 });
  }
  for (const item of [primary,unstarted,held,upcoming]) {
    const recovered = item === primary || item === unstarted;
    assert.equal(await BookingSlot.countDocuments({bookingId:item.id}),recovered ? 0 : 2);
    assert.equal(await Receipt.countDocuments({_id:item.id}),recovered ? 1 : 0);
    assert.equal(await NotificationOutbox.countDocuments({bookingId:item.id,state:'pending'}),recovered ? 1 : 0);
  }
  assert.equal(await Notification.countDocuments(),0);
  await assert.rejects(deliver(),/disabled/);
  console.log('PASS: Two cancellations, replay, incident hold and future reservation on the same charger');

  // The existing API is development-only. Finish the test worker before this isolated HTTP phase.
  stage = 'loopback app and activation';
  for (const key of switches) delete process.env[key];
  Object.assign(process.env,{ NODE_ENV:'development',CORS_ORIGINS:origin,
    JWT_ACCESS_SECRET:hex(32),CHARGING_AUTH_TEST_KEY:hex(32) });
  assert.throws(() => start(),/disabled/);
  const { default:app } = await import('../src/app.js');
  server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  base = 'http://127.0.0.1:'+server.address().port+'/api/v1';
  await call(driver,'/notifications',404);
  process.env.BOOKING_API_TEST_ENABLED = 'true';
  process.env.CHARGING_API_TEST_ENABLED = 'true';
  await call(null,'/notifications',401);

  stage = 'delivery failure after both inbox writes';
  const eventId = primary.id+':2',mutedId = unstarted.id+':2';
  // Defer the second event so this failure always targets the two-recipient delivery.
  await NotificationOutbox.updateOne({_id:mutedId},{$set:{nextAttemptAt:new Date(Date.now()+3600000)}});
  const update = Notification.updateOne;
  let writes = 0;
  try {
    Notification.updateOne = async function (...args) {
      const result = await update.apply(this,args);
      if (++writes === 2) throw new Error('Synthetic delivery failure');
      return result;
    };
    assert.deepEqual(await deliver(1),{processed:0,failed:1});
    assert.equal(writes,2);
  } finally { Notification.updateOne = update; }
  assert.equal(await Notification.countDocuments(),0);
  const pending = await NotificationOutbox.findById(eventId).lean();
  assert.equal(pending.state,'pending');
  assert.equal(pending.attempts,1);
  assert.ok(pending.nextAttemptAt instanceof Date);
  assert.equal(await Receipt.countDocuments(),2);
  await NotificationOutbox.updateMany({_id:{$in:[eventId,mutedId]}},{$set:{nextAttemptAt:new Date(0)}});
  const runs = await Promise.all([deliver(5),deliver(5)]);
  assert.equal(runs.reduce((n,r) => n+r.processed,0),2);
  assert.equal(runs.reduce((n,r) => n+r.failed,0),0);
  assert.deepEqual(await deliver(),{processed:0,failed:0});
  assert.equal(await NotificationOutbox.countDocuments({state:'processed'}),2);
  assert.equal(await Notification.countDocuments(),3);
  console.log('PASS: Failed delivery left both inboxes empty, competing retries created three permitted notifications');

  stage = 'private inboxes and links';
  const [item] = await inbox(driver,1),hostItems = await inbox(owner,2);
  assert.equal(item.audience,'driver');
  assert.equal(notificationLink(item),'/bookings/'+primary.id);
  assert.deepEqual(hostItems.map(row => row.bookingId).sort(),[primary.id,unstarted.id].sort());
  for (const row of hostItems) {
    assert.equal(row.audience,'host');
    assert.equal(notificationLink(row),'/host/bookings?booking='+row.bookingId);
  }
  await inbox(muted,0);
  await inbox(outsider,0);
  await call(owner,'/notifications/'+item.id+'/read',404,'PATCH');
  assert.equal(await unread(driver),1);
  const readPath = '/notifications/'+item.id+'/read';
  const readAt = (await call(driver,readPath,200,'PATCH')).readAt;
  assert.ok(Number.isFinite(Date.parse(readAt)));
  assert.equal((await call(driver,readPath,200,'PATCH')).readAt,readAt);
  assert.equal(await unread(driver),0);
  assert.equal(await unread(owner),2);
  console.log('PASS: Driver and host links, booking opt-out, private read receipts and unrelated account isolation');

  stage = 'booking history and location privacy';
  const detail = parseDetails(await call(driver,notificationLink(item)),primary.id);
  assert.equal(detail.status,'cancelled');
  assert.equal(detail.revision,2);
  assert.equal(canCancel(detail),false);
  assert.equal(canReveal(detail),false);
  const query = new URLSearchParams(hostHistoryParams('cancelled'));
  const history = parseHostPage(await call(owner,'/bookings?'+query));
  assert.deepEqual(history.bookings.map(row => row.id).sort(),[primary.id,unstarted.id].sort());
  for (const row of history.bookings) assert.deepEqual(hostActions(row),[]);
  await call(outsider,'/bookings/'+primary.id,404);
  await call(driver,'/bookings/'+primary.id+'/location',404);
  await call(outsider,'/bookings/'+upcoming.id+'/location',404);
  const location = parseLocation(await call(driver,'/bookings/'+upcoming.id+'/location'));
  assert.ok(location.address.includes(address));
  assert.equal(await BookingLocationAccess.countDocuments(),1);
  assert.equal(await BookingLocationAccess.countDocuments({bookingId:upcoming.id}),1);
  console.log('PASS: Cancelled booking detail and host history, private location denied, eligible location audited');

  stage = 'terminal actions and stale clients';
  await terminal(driver,'driver',primary);
  await terminal(owner,'host',primary);
  await terminal(muted,'driver',unstarted);
  await terminal(owner,'host',unstarted);
  await call(outsider,recovery(primary.id),404);
  await call(driver,'/bookings/'+primary.id+'/cancel',409,'PATCH',{revision:1});
  await call(driver,'/bookings/'+primary.id+'/check-in',409,'POST',{revision:2});
  await call(muted,'/bookings/'+unstarted.id+'/check-in',409,'POST',{revision:2});
  await call(owner,'/charging-sessions/'+primary.session+'/start',409,'POST',{revision:1});
  assert.equal((await ChargingSession.findById(primary.session).lean()).status,'cancelled');
  assert.equal((await ChargingSession.findById(held.session).lean()).status,'checked_in');
  assert.equal(await ChargingSession.countDocuments(),2);
  assert.equal(await BookingSlot.countDocuments(),4);
  for (const f of [primary,unstarted,held,upcoming]) {
    const row = await Booking.findById(f.id).lean();
    const cancelled = f === primary || f === unstarted;
    assert.equal(row.status,cancelled ? 'cancelled' : 'confirmed');
    assert.equal(row.revision,cancelled ? 2 : 1);
    assert.equal(await BookingSlot.countDocuments({bookingId:f.id}),cancelled ? 0 : 2);
  }
  assert.equal(await NotificationOutbox.countDocuments(),2);
  assert.equal(await Receipt.countDocuments(),2);
  assert.equal(await DisputeEvent.countDocuments({caseId:report.id}),1);
  assert.equal((await Charger.findById(chargerId).lean()).availabilityStatus,'available');
  console.log('PASS: Both recovery views suppress actions, stale cancellation, check-in and charging start rejected');

  stage = 'logout and runtime deactivation';
  await AuthSession.updateOne({_id:driver.sessionId},{$set:{revokedAt:new Date()}});
  await call(driver,'/notifications',401);
  await call(driver,recovery(primary.id),401);
  delete process.env.BOOKING_API_TEST_ENABLED;
  await call(owner,'/notifications',404);
  await assert.rejects(deliver(),/disabled/);
  console.log('PASS: Revoked login and runtime deactivation');
} catch (error) {
  console.error('FAIL: Recovery journey at '+stage+' ('+error.name+')');
  process.exitCode = 1;
} finally {
  await worker?.stop();
  if (server?.listening) {
    const closed = once(server,'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }
  for (const [key,value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    if (owned) {
      assert.equal(owned,mongoose.connection.db);
      assert.equal(owned.databaseName,name);
      assert.equal(await owned.dropDatabase(),true);
      console.log('PASS: Temporary recovery journey database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only '+name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
