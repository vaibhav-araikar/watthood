import mongoose from 'mongoose';
import Booking from '../models/booking.model.js';
import User from '../models/user.model.js';
import Host from '../models/host.model.js';
import Charger from '../models/charger.model.js';
import AuthSession from '../models/authSession.model.js';
import BookingLocationAccess from '../models/bookingLocationAccess.model.js';
import {locationAllowed,privateLocation} from '../utils/bookingLocation.js';
import {bookingError} from '../utils/bookingReservation.js';
const denied=()=>bookingError(404,'Location unavailable');
const lock=async(Model,filter,session)=>{const r=await Model.updateOne(filter,{$inc:{__v:1}},{session,timestamps:false});if(r.modifiedCount!==1)throw denied();};
export async function discloseBookingLocation(auth,id){
  if(!auth||auth.scope!=='account'||!mongoose.isObjectIdOrHexString(auth.userId)||!mongoose.isObjectIdOrHexString(auth.sessionId))throw bookingError(401,'Account session required');
  if(!mongoose.isObjectIdOrHexString(id))throw bookingError(400,'Invalid booking ID');
  return mongoose.connection.transaction(async session=>{
    const now=new Date();
    await lock(User,{_id:auth.userId,accountStatus:'active',emailVerifiedAt:{$type:'date'}},session);
    await lock(AuthSession,{_id:auth.sessionId,userId:auth.userId,revokedAt:null,expiresAt:{$gt:now}},session);
    const booking=await Booking.findOne({_id:id,driverId:auth.userId}).session(session).lean();
    if(!booking)throw denied();
    const driver=await User.findById(auth.userId).session(session).lean();
    const host=await Host.findById(booking.hostId).session(session).lean();
    const owner=host&&await User.findById(host.userId).session(session).lean();
    const charger=await Charger.findById(booking.chargerId).select('hostId status archivedAt availabilityStatus locationVerified locationVerifiedAt locationConfirmedAt confirmsSafeAccess address location').session(session).lean();
    if(!locationAllowed({booking,driver,host,owner,charger,now}))throw denied();
    const result=privateLocation(charger);if(!result)throw denied();
    // Coordinate with cancellation, account suspension and charger changes through writes to the same records.
    await lock(User,{_id:owner._id,accountStatus:'active'},session);
    await lock(Host,{_id:host._id,status:'approved'},session);
    await lock(Charger,{_id:charger._id,status:'approved',locationVerified:true},session);
    await lock(Booking,{_id:booking._id,status:booking.status,revision:booking.revision},session);
    if(!locationAllowed({booking,driver,host,owner,charger,now:new Date()}))throw denied();
    await BookingLocationAccess.create([{bookingId:booking._id,driverId:driver._id,chargerId:charger._id,sessionId:auth.sessionId}],{session});
    return result;
  });
}
