import NotificationOutbox from '../src/models/notificationOutbox.model.js';
import assert from 'node:assert/strict';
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
assert.equal(process.env.NODE_ENV,'development');
assert.ok(process.env.WATTHOOD_TEST_MONGO_URI,'Dedicated test URI required');
const dbName='wh_test_booking_'+randomUUID().replaceAll('-','').slice(0,16);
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
  await AuthSession.updateOne({_id:d.auth.sessionId},{$set:{revokedAt:new Date()}});
  await assert.rejects(reserveBooking(d.auth,d.body),e=>e.status===409);
  await Charger.updateOne({_id:charger},{$set:{status:'suspended'}});
  await assert.rejects(reserveBooking(contenders[1-win].auth,body(contenders[1-win],'booking_suspended_test',3)),e=>e.status===409);
  assert.equal(await Booking.countDocuments(),1);assert.equal(await BookingSlot.countDocuments(),2);
  console.log('ALL BOOKING RESERVATION DATABASE CHECKS PASSED');
} finally {
  try {if(mongoose.connection.readyState===1 && mongoose.connection.name===dbName){await mongoose.connection.dropDatabase();console.log('PASS: Temporary booking database removed');}} finally {await mongoose.disconnect();}
}
