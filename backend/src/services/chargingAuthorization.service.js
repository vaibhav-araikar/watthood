import mongoose from 'mongoose';
import Booking from '../models/booking.model.js';
import ChargingSession from '../models/chargingSession.model.js';
import ChargingAuthorization from '../models/chargingAuthorization.model.js';
import User from '../models/user.model.js';
import Host from '../models/host.model.js';
import Charger from '../models/charger.model.js';
import Vehicle from '../models/vehicle.model.js';
import AuthSession from '../models/authSession.model.js';
import { bookingError } from '../utils/bookingReservation.js';
import { eligibleForSessionStart, SESSION_STATUS as S } from '../utils/chargingSession.js';
import { planChallengeIssue, planChallengeVerification } from '../utils/chargingAuthorizationPolicy.js';
const same=(a,b)=>String(a)===String(b);
const lock=async(Model,filter,session)=>{
  const result=await Model.updateOne(filter,{$inc:{__v:1}},{session,timestamps:false});
  if(result.modifiedCount!==1) throw bookingError(409,'Charging authorization eligibility changed');
};
async function loadContext(auth,id,revision,role,session,allowedStatuses=[S.CHECKED_IN,S.AWAITING_AUTHORIZATION]){
  if(!auth || auth.scope!=='account' || !mongoose.isObjectIdOrHexString(auth.userId)||!mongoose.isObjectIdOrHexString(auth.sessionId)) throw bookingError(401,'Account session required');
  if(!mongoose.isObjectIdOrHexString(id)||!Number.isSafeInteger(revision)||revision<0) throw bookingError(400,'Invalid authorization request');
  const now=new Date();
  const charging=await ChargingSession.findById(id).session(session).lean();
  if(!charging) throw bookingError(404,'Charging session not found');
  const host=await Host.findById(charging.hostId).session(session).lean();
  if(!host || !same(auth.userId,role==='driver'?charging.driverId:host.userId)) throw bookingError(404,'Charging session not found');
  if(charging.revision!==revision || !allowedStatuses.includes(charging.status)) throw bookingError(409,'Charging session changed');
  const booking=await Booking.findById(charging.bookingId).session(session).lean();
  const owner=await User.findById(host.userId).session(session).lean();
  const driver=await User.findById(charging.driverId).session(session).lean();
  const charger=await Charger.findById(charging.chargerId).session(session).lean();
  const vehicle=await Vehicle.findById(charging.vehicleId).session(session).lean();
  if(!eligibleForSessionStart({booking,host,owner,driver,charger,vehicle,now}) || ['driverId','hostId','chargerId','vehicleId'].some(k=>!same(charging[k],booking[k])) || charging.pricePerKWhPaise!==booking.pricePerKWhPaise || charging.powerKW!==booking.powerKW) throw bookingError(409,'Booking not eligible for authorization');
  await lock(User,{_id:driver._id,accountStatus:'active',emailVerifiedAt:{$type:'date'},role:{$in:['driver','pending_host','verified_host']}},session);
  await lock(User,{_id:owner._id,accountStatus:'active',emailVerifiedAt:{$type:'date'},role:'verified_host'},session);
  await lock(AuthSession,{_id:auth.sessionId,userId:auth.userId,revokedAt:null,expiresAt:{$gt:now}},session);
  await lock(Booking,{_id:booking._id,status:'confirmed',revision:booking.revision},session);
  await lock(Host,{_id:host._id,status:'approved'},session);
  await lock(Charger,{_id:charger._id,status:'approved',availabilityStatus:'available',acceptScheduledBookings:true,archivedAt:null},session);
  await lock(Vehicle,{_id:vehicle._id,userId:driver._id,archivedAt:null},session);
  await lock(ChargingSession,{_id:charging._id,revision,status:charging.status},session);
  return {charging,booking,host,charger,context:{sessionId:String(charging._id),driverId:String(charging.driverId),hostId:String(charging.hostId),revision},now:+now};
}
// Internal only. Caller supplies server-held HMAC key, never request-controlled input.
export async function issueAuthorization(auth,id,revision,key){
  return mongoose.connection.transaction(async session=>{
    const {charging,context,now}=await loadContext(auth,id,revision,'driver',session);
    const previous=await ChargingAuthorization.findById(id).select('+digest').session(session).lean();
    if(charging.status===S.AWAITING_AUTHORIZATION&&!previous) throw bookingError(409,'Authorization record missing');
    if(charging.status===S.CHECKED_IN&&previous) throw bookingError(409,'Authorization record already exists');
    const nextRevision=revision+1;
    const plan=planChallengeIssue(previous,{...context,revision:nextRevision},key,now);
    await ChargingAuthorization.updateOne({_id:id},{$set:plan.record},{upsert:true,session,runValidators:true});
    const result=await ChargingSession.updateOne({_id:id,revision},{$set:{status:S.AWAITING_AUTHORIZATION},$inc:{revision:1}},{session,runValidators:true});
    if(result.modifiedCount!==1) throw bookingError(409,'Charging session changed');
    return {token:plan.token,expiresAt:plan.record.expiresAt,revision:nextRevision};
  });
}
export async function verifyAuthorization(auth,id,revision,token,key){
  const result=await mongoose.connection.transaction(async session=>{
    const {charging,context,now}=await loadContext(auth,id,revision,'host',session);
    if(charging.status!==S.AWAITING_AUTHORIZATION) throw bookingError(409,'Authorization not pending');
    const record=await ChargingAuthorization.findById(id).select('+digest').session(session).lean();
    const plan=planChallengeVerification(record,context,key,token,now);
    if(plan.changed){
      const updated=await ChargingAuthorization.updateOne({_id:id,sessionRevision:revision,attempts:record.attempts,consumedAt:null},{$set:{attempts:plan.record.attempts,consumedAt:plan.record.consumedAt}},{session,runValidators:true});
      if(updated.modifiedCount!==1) throw bookingError(409,'Authorization changed');
    }
    return {accepted:plan.accepted};
  });
  // Throw only after transaction commits, otherwise failed attempts would roll back.
  if(!result.accepted) throw bookingError(409,'Authorization rejected');
  return {authorized:true,revision};
}

// Shared transactional eligibility guard for pre-start meter operations.
export { loadContext as loadAuthorizationContext };
