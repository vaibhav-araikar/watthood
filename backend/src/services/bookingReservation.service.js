import { enqueueBookingNotification } from './bookingNotification.service.js';
import mongoose from 'mongoose';
import Booking from '../models/booking.model.js';
import BookingSlot from '../models/bookingSlot.model.js';
import User from '../models/user.model.js';
import Host from '../models/host.model.js';
import Charger from '../models/charger.model.js';
import Vehicle from '../models/vehicle.model.js';
import AuthSession from '../models/authSession.model.js';
import {bookingSlots,validRequestWindow,withinOperatingHours,requestDeadline,eligibleForScheduledBooking,compatibleVehicle} from '../utils/booking.js';
import {estimateElectricity} from '../utils/bookingAvailability.js';
import {parseReservation,sameReservation,rateMatches,bookingError,hasUniqueIndex} from '../utils/bookingReservation.js';

// Internal engine only. Do not mount a write route until lifecycle and suspension handling are complete.
export async function verifyReservationIndexes(){
  const [bookings,slots]=await Promise.all([Booking.collection.indexes(),BookingSlot.collection.indexes()]);
  if(!hasUniqueIndex(bookings,{driverId:1,idempotencyKey:1},true)||!hasUniqueIndex(slots,{chargerId:1,startsAt:1})) throw bookingError(503,'Required reservation indexes missing');
}
const lock=async(Model,filter,session)=>{
  const result=await Model.updateOne(filter,{$inc:{__v:1}},{session,timestamps:false});
  if(result.modifiedCount!==1) throw bookingError(409,'Reservation eligibility changed');
};
const response=(b,replayed)=>({id:String(b._id),status:b.status,startsAt:b.startsAt,endsAt:b.endsAt,responseDeadline:b.responseDeadline,revision:b.revision,estimate:estimateElectricity(b.powerKW,b.pricePerKWhPaise,(b.endsAt-b.startsAt)/60000),replayed});
export async function reserveBooking(auth,body){
  const input=parseReservation(body);
  if(!auth||auth.scope!=='account'||!mongoose.isObjectIdOrHexString(auth.userId)||!mongoose.isObjectIdOrHexString(auth.sessionId)) throw bookingError(401,'Account session required');
  await verifyReservationIndexes();
  try {
    return await mongoose.connection.transaction(async session=>{
      const now=new Date();
      // Real writes on the same records serialize against suspension, revocation and charger updates.
      await lock(User,{_id:auth.userId,accountStatus:'active',emailVerifiedAt:{$type:'date'},role:{$in:['driver','pending_host','verified_host']}},session);
      await lock(AuthSession,{_id:auth.sessionId,userId:auth.userId,revokedAt:null,expiresAt:{$gt:now}},session);
      const previous=await Booking.findOne({driverId:auth.userId,idempotencyKey:input.idempotencyKey}).session(session).lean();
      if(previous){if(!sameReservation(previous,input)) throw bookingError(409,'Idempotency key already used');return response(previous,true);}
      if(!validRequestWindow(input.startsAt,input.endsAt,now)) throw bookingError(400,'Invalid booking window');
      const driver=await User.findById(auth.userId).session(session).lean();
      const charger=await Charger.findById(input.chargerId).session(session).lean();
      const host=charger&&await Host.findById(charger.hostId).session(session).lean();
      const owner=host&&await User.findById(host.userId).session(session).lean();
      if(!eligibleForScheduledBooking({charger,host,owner,driver})) throw bookingError(409,'Charger unavailable');
      if(!rateMatches(charger,input)) throw bookingError(412,'Charger rate changed');
      const vehicle=await Vehicle.findById(input.vehicleId).session(session).lean();
      if(!compatibleVehicle(vehicle,driver._id,charger,input.connector)||!withinOperatingHours(input.startsAt,input.endsAt,charger.configuration)) throw bookingError(400,'Vehicle or interval unavailable');
      await lock(User,{_id:owner._id,accountStatus:'active',role:'verified_host'},session);
      await lock(Host,{_id:host._id,status:'approved'},session);
      await lock(Charger,{_id:charger._id,status:'approved',availabilityStatus:'available',acceptScheduledBookings:true,archivedAt:null},session);
      await lock(Vehicle,{_id:vehicle._id,userId:driver._id,archivedAt:null},session);
      const slots=bookingSlots(input.startsAt,input.endsAt);
      if(await BookingSlot.exists({chargerId:charger._id,startsAt:{$in:slots}}).session(session)) {
        throw Object.assign(bookingError(409,'Slots unavailable'),{code:'SLOT_UNAVAILABLE'});
      }
      const [booking]=await Booking.create([{driverId:driver._id,hostId:host._id,chargerId:charger._id,vehicleId:vehicle._id,connector:input.connector,startsAt:input.startsAt,endsAt:input.endsAt,responseDeadline:requestDeadline(input.startsAt,now),idempotencyKey:input.idempotencyKey,powerKW:charger.powerKW,pricePerKWhPaise:charger.pricePerKWhPaise}],{session});
      await BookingSlot.insertMany(slots.map(startsAt=>({bookingId:booking._id,chargerId:charger._id,startsAt})),{session,ordered:true});
      await enqueueBookingNotification(booking, 'requested', 0, session);
      return response(booking,false);
    });
  } catch(error){if(error.code===11000) throw bookingError(409,'Reservation conflict; retry with same key');throw error;}
}
