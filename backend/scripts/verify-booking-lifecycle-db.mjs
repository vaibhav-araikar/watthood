import { bookingNotificationEvent } from '../src/utils/bookingNotification.js';
import NotificationOutbox from '../src/models/notificationOutbox.model.js';
import assert from 'node:assert/strict';
import {startBookingScheduler} from '../src/utils/bookingScheduler.js';
import {randomUUID} from 'node:crypto';
import mongoose from 'mongoose';
import Booking from '../src/models/booking.model.js';
import BookingSlot from '../src/models/bookingSlot.model.js';
import User from '../src/models/user.model.js';
import Host from '../src/models/host.model.js';
import Charger from '../src/models/charger.model.js';
import Vehicle from '../src/models/vehicle.model.js';
import AuthSession from '../src/models/authSession.model.js';
import {reserveBooking,verifyReservationIndexes} from '../src/services/bookingReservation.service.js';
import {changeBookingLifecycle,expireRequestedBookings} from '../src/services/bookingLifecycle.service.js';
assert.equal(process.env.NODE_ENV,'development');
assert.ok(process.env.WATTHOOD_TEST_MONGO_URI,'Dedicated test URI required');
const dbName='wh_test_lifecycle_'+randomUUID().replaceAll('-','').slice(0,16);
assert.ok(Buffer.byteLength(dbName)<=38);
const oid=()=>new mongoose.Types.ObjectId();
try {
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{dbName,serverSelectionTimeoutMS:10000});
  assert.equal(mongoose.connection.name,dbName);
  for(const M of [NotificationOutbox,Booking,BookingSlot,User,Host,Charger,Vehicle,AuthSession]) await M.createIndexes();
  await verifyReservationIndexes();
  const now=new Date(),owner=oid(),host=oid(),charger=oid();
  const makeUser=async(role,i)=>{const _id=oid();await User.collection.insertOne({_id,role,accountStatus:'active',emailVerifiedAt:now,email:`booking${i}@example.test`,phone:`900000000${i}`,name:'Synthetic test user',passwordHash:'fixture'});return _id;};
  const ownerId=await makeUser('verified_host',1);
  await Host.collection.insertOne({_id:host,userId:ownerId,status:'approved'});
  await Charger.collection.insertOne({_id:charger,hostId:host,status:'approved',archivedAt:null,availabilityStatus:'available',acceptScheduledBookings:true,locationVerified:true,locationVerifiedAt:now,locationConfirmedAt:now,confirmsSafeAccess:true,location:{type:'Point',coordinates:[79,21]},connectorTypes:['type2'],powerKW:7.4,pricePerKWhPaise:1000,configuration:{timeZone:'Asia/Kolkata',operatingHours:Array.from({length:7},(_,i)=>({day:i+1,opensAt:'00:00',closesAt:'24:00'}))}});
  async function driver(i){const userId=await makeUser('driver',i),sessionId=oid(),vehicleId=oid();await AuthSession.collection.insertOne({_id:sessionId,userId,revokedAt:null,expiresAt:new Date(+now+3600000),refreshTokenHash:'fixture'+i});await Vehicle.collection.insertOne({_id:vehicleId,userId,archivedAt:null,connectorTypes:['type2']});return {auth:{userId,sessionId,scope:'account'},vehicleId:String(vehicleId)};}
  const a=await driver(2),b=await driver(3);
  const start=Math.ceil((+now+3600000)/1800000)*1800000;
  const body=(d,key,offset=0)=>({chargerId:String(charger),vehicleId:d.vehicleId,connector:'type2',startsAt:new Date(start+offset*1800000).toISOString(),endsAt:new Date(start+(offset+2)*1800000).toISOString(),idempotencyKey:key});
  const contenders=[{...a,body:body(a,'booking_test_key_a')},{...b,body:body(b,'booking_test_key_b')}];
  const results=await Promise.allSettled(contenders.map(d=>reserveBooking(d.auth,d.body)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const loser=results.find(r=>r.status==='rejected');assert.equal(loser.reason.status,409);
  assert.equal(await Booking.countDocuments(),1);assert.equal(await BookingSlot.countDocuments(),2);
  const win=results.findIndex(r=>r.status==='fulfilled'),d=contenders[win];
  const replay=await reserveBooking(d.auth,d.body);assert.equal(replay.id,results[win].value.id);assert.equal(replay.replayed,true);
  await assert.rejects(reserveBooking(d.auth,body(d,d.body.idempotencyKey,3)),e=>e.status===409);
  await assert.rejects(reserveBooking(d.auth,{...body(d,'booking_wrong_vehicle',3),vehicleId:contenders[1-win].vehicleId}),e=>e.status===400);
  const hostSession=oid();
  await AuthSession.collection.insertOne({_id:hostSession,userId:ownerId,revokedAt:null,expiresAt:new Date(+now+3600000),refreshTokenHash:'fixturehost'});
  const hostAuth={userId:ownerId,sessionId:hostSession,scope:'account'};
  const id=replay.id;
  await assert.rejects(changeBookingLifecycle(contenders[1-win].auth,id,{action:'cancel',revision:0}),e=>e.status===404);
  await assert.rejects(changeBookingLifecycle(d.auth,id,{action:'accept',revision:0}),e=>e.status===403);
  const confirmed=await changeBookingLifecycle(hostAuth,id,{action:'accept',revision:0});
  assert.equal(confirmed.status,'confirmed');assert.equal(await BookingSlot.countDocuments(),2);
  await assert.rejects(changeBookingLifecycle(d.auth,id,{action:'cancel',revision:0}),e=>e.status===409);
  await changeBookingLifecycle(d.auth,id,{action:'cancel',revision:1});assert.equal(await BookingSlot.countDocuments(),0);
  const rejected=await reserveBooking(d.auth,body(d,'lifecycle_reject_key',3));
  await changeBookingLifecycle(hostAuth,rejected.id,{action:'reject',revision:0});assert.equal(await BookingSlot.countDocuments(),0);
  const expired=await reserveBooking(d.auth,body(d,'lifecycle_expire_key',3));
  await Booking.collection.updateOne({_id:new mongoose.Types.ObjectId(expired.id)},{$set:{responseDeadline:new Date(Date.now()-1000)}});
  assert.equal((await expireRequestedBookings()).expired,1);assert.equal(await BookingSlot.countDocuments(),0);
  assert.equal((await expireRequestedBookings()).expired,0);
  const race=await reserveBooking(d.auth,body(d,'lifecycle_race_key',3));
  const outcomes=await Promise.allSettled([changeBookingLifecycle(hostAuth,race.id,{action:'accept',revision:0}),changeBookingLifecycle(d.auth,race.id,{action:'cancel',revision:0})]);
  assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
  const final=await Booking.findById(race.id).lean();assert.equal(final.revision,1);assert.equal(await BookingSlot.countDocuments(),final.status==='confirmed'?2:0);
  // Two independent scheduler instances must not release the same reservation twice.
  const scheduled=await reserveBooking(d.auth,body(d,'scheduler_expire_key',6));
  await Booking.collection.updateOne({_id:new mongoose.Types.ObjectId(scheduled.id)},{$set:{responseDeadline:new Date(Date.now()-1000)}});
  const runs=[];
  const workers=Array.from({length:2},()=>startBookingScheduler({expire:async limit=>{const result=await expireRequestedBookings(limit);runs.push(result);return result;}}));
  try {await Promise.all(workers.map(worker=>worker.stop()));} finally {await Promise.all(workers.map(worker=>worker.stop()));}
  assert.equal(runs.length,2);
  assert.equal(runs.reduce((sum,r)=>sum+r.expired,0),1);
  assert.equal((await Booking.findById(scheduled.id).lean()).status,'expired');
  assert.equal(await BookingSlot.countDocuments({bookingId:scheduled.id}),0);
  assert.equal((await Booking.findById(scheduled.id).lean()).revision,1);
  // A missing slot must roll back only its booking, not block the next candidate.
  const broken=await reserveBooking(d.auth,body(d,'scheduler_broken_key',12));
  const healthy=await reserveBooking(d.auth,body(d,'scheduler_healthy_key',15));
  const brokenId=new mongoose.Types.ObjectId(broken.id),healthyId=new mongoose.Types.ObjectId(healthy.id);
  await Booking.collection.updateOne({_id:brokenId},{$set:{responseDeadline:new Date(Date.now()-2000)}});
  await Booking.collection.updateOne({_id:healthyId},{$set:{responseDeadline:new Date(Date.now()-1000)}});
  const missing=await BookingSlot.collection.findOne({bookingId:brokenId});
  assert.ok(missing);
  await BookingSlot.collection.deleteOne({_id:missing._id});
  const first=await expireRequestedBookings(1);
  assert.equal(first.failed,1);assert.equal(first.expired,0);assert.ok(first.nextCursor);
  const second=await expireRequestedBookings(1,first.nextCursor);
  assert.equal(second.expired,1);assert.equal(second.failed,0);
  assert.equal((await Booking.findById(brokenId)).status,'requested');
  assert.equal((await Booking.findById(healthyId)).status,'expired');
  assert.equal(await BookingSlot.countDocuments({bookingId:healthyId}),0);
  assert.equal(await NotificationOutbox.countDocuments({bookingId:brokenId}),1);
  await BookingSlot.collection.insertOne(missing);
  const retry=await expireRequestedBookings();
  assert.equal(retry.expired,1);assert.equal(retry.failed,0);
  assert.equal(await BookingSlot.countDocuments({bookingId:brokenId}),0);
  console.log('PASS: Expiration failure isolation, cursor rotation, rollback and recovery');
  // Every committed transition has one event; retries and rejected actions have none.
  const bookings = await Booking.find().lean();
  for (const booking of bookings) {
    const events = await NotificationOutbox.find({bookingId:booking._id}).sort({revision:1}).lean();
    assert.deepEqual(events.map(e=>e.revision), Array.from({length:booking.revision+1},(_,i)=>i));
    assert.equal(events[0].bookingStatus,'requested');
    assert.equal(events.at(-1).bookingStatus,booking.status);
    assert.ok(events.every(e=>e.state==='pending' && String(e.driverId)===String(booking.driverId) && String(e.hostId)===String(booking.hostId)));
  }
  // Force a transaction failure by inserting the next event before a valid cancellation.
  const rollback = await reserveBooking(d.auth,body(d,'outbox_rollback_key',9));
  const rollbackBooking = await Booking.findById(rollback.id).lean();
  const collision = bookingNotificationEvent(rollbackBooking,'cancelled',1);
  await NotificationOutbox.create(collision);
  await assert.rejects(changeBookingLifecycle(d.auth,rollback.id,{action:'cancel',revision:0}),e=>e.code===11000);
  assert.equal((await Booking.findById(rollback.id)).status,'requested');
  assert.equal(await BookingSlot.countDocuments({bookingId:rollback.id}),2);
  await NotificationOutbox.deleteOne({_id:collision._id});
  await changeBookingLifecycle(d.auth,rollback.id,{action:'cancel',revision:0});
  assert.equal(await NotificationOutbox.countDocuments({bookingId:rollback.id}),2);
  console.log('PASS: Transactional notification outbox, replay deduplication and rollback');
  console.log('PASS: Scheduler startup, concurrent workers and atomic expiration');
  console.log('ALL BOOKING LIFECYCLE DATABASE CHECKS PASSED');
} finally {
  try {if(mongoose.connection.readyState===1 && mongoose.connection.name===dbName){await mongoose.connection.dropDatabase();console.log('PASS: Temporary booking database removed');}} finally {await mongoose.disconnect();}
}
