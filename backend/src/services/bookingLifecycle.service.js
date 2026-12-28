import {reconcileCancelledCharging} from './chargingRecovery.service.js';
import { expirationFilter, processExpirationCandidates } from '../utils/expirationBatch.js';
import { enqueueBookingNotification } from './bookingNotification.service.js';
import {bookingVoice} from '../utils/bookingVoice.js';
import mongoose from 'mongoose';
import Booking from '../models/booking.model.js';
import BookingSlot from '../models/bookingSlot.model.js';
import User from '../models/user.model.js';
import Host from '../models/host.model.js';
import Charger from '../models/charger.model.js';
import Vehicle from '../models/vehicle.model.js';
import AuthSession from '../models/authSession.model.js';
import { bookingSlots, eligibleForScheduledBooking, compatibleVehicle, withinOperatingHours } from '../utils/booking.js';
import { bookingError } from '../utils/bookingReservation.js';
import { parseLifecycle, planLifecycle } from '../utils/bookingLifecycle.js';
import { verifyReservationIndexes } from './bookingReservation.service.js';
const lock=async(Model,filter,session)=>{const r=await Model.updateOne(filter,{$inc:{__v:1}},{session,timestamps:false});if(r.modifiedCount!==1)throw bookingError(409,'Booking eligibility changed');};
const same=(a,b)=>String(a)===String(b);
async function apply(b,plan,session){
  const slots=bookingSlots(b.startsAt,b.endsAt);
  const held=await BookingSlot.find({bookingId:b._id}).session(session).lean();
  if(held.length!==slots.length||held.some(h=>!same(h.chargerId,b.chargerId)||!slots.some(s=>+s===+h.startsAt)))throw bookingError(409,'Reservation integrity requires review');
  const r=await Booking.updateOne({_id:b._id,status:b.status,revision:b.revision},{$set:{status:plan.status},$inc:{revision:1}},{session,runValidators:true});
  if(r.modifiedCount!==1)throw bookingError(409,'Booking changed');
  if(plan.releaseSlots)await reconcileCancelledCharging(b,session);
  if(plan.releaseSlots){const deleted=await BookingSlot.deleteMany({bookingId:b._id},{session});if(deleted.deletedCount!==slots.length)throw bookingError(409,'Slot release conflict');}
  await enqueueBookingNotification(b, plan.status, b.revision+1, session);
  return {id:String(b._id),status:plan.status,revision:b.revision+1};
}
// Internal only: do not mount routes until safety coordination and disclosure policy are complete.
export async function changeBookingLifecycle(auth,id,body){
  const input=parseLifecycle(id,body);
  if(!auth||auth.scope!=='account'||!mongoose.isObjectIdOrHexString(auth.userId)||!mongoose.isObjectIdOrHexString(auth.sessionId))throw bookingError(401,'Account session required');
  await verifyReservationIndexes();
  const result=await mongoose.connection.transaction(async session=>{
    const now=new Date();
    await lock(User,{_id:auth.userId,accountStatus:'active',emailVerifiedAt:{$type:'date'},role:{$in:['driver','pending_host','verified_host']}},session);
    await lock(AuthSession,{_id:auth.sessionId,userId:auth.userId,revokedAt:null,expiresAt:{$gt:now}},session);
    const b=await Booking.findById(input.id).session(session).lean();
    if(!b)throw bookingError(404,'Booking not found');
    const host=await Host.findById(b.hostId).session(session).lean();
    const actor=same(b.driverId,auth.userId)?'driver':host&&same(host.userId,auth.userId)?'host':null;
    if(!actor)throw bookingError(404,'Booking not found');
    if(b.revision!==input.revision)throw bookingError(409,'Booking revision changed');
    const plan=planLifecycle(b,input.action,actor,now);
    if(input.action==='accept'){
      const charger=await Charger.findById(b.chargerId).session(session).lean();
      const driver=await User.findById(b.driverId).session(session).lean();
      const owner=host&&await User.findById(host.userId).session(session).lean();
      const vehicle=await Vehicle.findById(b.vehicleId).session(session).lean();
      if(!eligibleForScheduledBooking({charger,host,owner,driver})||!compatibleVehicle(vehicle,b.driverId,charger,b.connector)||!withinOperatingHours(b.startsAt,b.endsAt,charger.configuration))throw bookingError(409,'Booking no longer eligible');
      await lock(User,{_id:b.driverId,accountStatus:'active',emailVerifiedAt:{$type:'date'}},session);
      await lock(Host,{_id:b.hostId,status:'approved'},session);
      await lock(Charger,{_id:b.chargerId,status:'approved',archivedAt:null,availabilityStatus:'available',acceptScheduledBookings:true},session);
      await lock(Vehicle,{_id:b.vehicleId,userId:b.driverId,archivedAt:null},session);
    }
    return apply(b,plan,session);
  });
  if (result.status!=='confirmed') bookingVoice.close(result.id);
  return result;
}
// Explicit bounded maintenance operation, not an HTTP action or scheduled job.
export async function expireRequestedBookings(limit=50,cursor=null){
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw bookingError(400,'Invalid expiration batch size');
  await verifyReservationIndexes();
  const candidates=await Booking.find(expirationFilter(new Date(),cursor)).sort({responseDeadline:1,_id:1}).limit(limit).select('_id responseDeadline').lean();
  return processExpirationCandidates(candidates,candidate=>mongoose.connection.transaction(async session=>{
      const now=new Date();
      const b=await Booking.findOne({_id:candidate._id,status:'requested',responseDeadline:{$lte:now}}).session(session).lean();
      if(!b)return false;
      await apply(b,planLifecycle(b,'expire','system',now),session);return true;
    }),limit);
}
