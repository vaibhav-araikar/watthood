import {stoppedMeter} from '../utils/chargingReadout.js';
import mongoose from 'mongoose';
import Booking from '../models/booking.model.js';
import ChargingSession from '../models/chargingSession.model.js';
import ChargingAuthorization from '../models/chargingAuthorization.model.js';
import MeterReading from '../models/meterReading.model.js';
import Host from '../models/host.model.js';
import User from '../models/user.model.js';
import AuthSession from '../models/authSession.model.js';
import Charger from '../models/charger.model.js';
import Vehicle from '../models/vehicle.model.js';
import {eligibleForSessionStart} from '../utils/chargingSession.js';
import {publicSession} from '../utils/chargingApi.js';
import {cancellationDecision,recoveryHints} from '../utils/chargingRecovery.js';
import {bookingError} from '../utils/bookingReservation.js';
const same=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
// Caller already coordinates the booking write in the same transaction.
export async function reconcileCancelledCharging(booking,session){
 if(!session?.inTransaction())throw bookingError(500,'Booking transaction required');
 const row=await ChargingSession.findOne({bookingId:booking._id}).session(session).lean();
 if(!cancellationDecision(row?.status))return;
 if(['driverId','hostId','chargerId','vehicleId'].some(k=>!same(row[k],booking[k])))throw bookingError(409,'Charging binding requires review');
 const updated=await ChargingSession.updateOne({_id:row._id,status:row.status,revision:row.revision},{$set:{status:'cancelled'},$inc:{revision:1}},{session,runValidators:true});
 if(updated.modifiedCount!==1)throw bookingError(409,'Charging session changed');
 // Preserve the authorization record and audit limits. Cancelled state and revision invalidate its use.
}
export async function getChargingRecovery(auth,bookingId){
 if(auth?.scope!=='account'||!mongoose.isObjectIdOrHexString(auth.userId)||!mongoose.isObjectIdOrHexString(auth.sessionId))throw bookingError(401,'Account session required');
 return mongoose.connection.transaction(async session=>{
  const now=new Date();
  const actor=await User.findOne({_id:auth.userId,accountStatus:'active',emailVerifiedAt:{$type:'date'},role:{$in:['driver','pending_host','verified_host']}}).session(session).lean();
  const account=await AuthSession.exists({_id:auth.sessionId,userId:auth.userId,revokedAt:null,expiresAt:{$gt:now}}).session(session);
  if(!actor||!account)throw bookingError(401,'Account session required');
  const booking=await Booking.findById(bookingId).session(session).lean();
  if(!booking)throw bookingError(404,'Booking not found');
  const host=await Host.findById(booking.hostId).session(session).lean();
  const role=same(booking.driverId,auth.userId)?'driver':actor.role==='verified_host'&&host?.status==='approved'&&same(host.userId,auth.userId)?'host':null;
  if(!role)throw bookingError(404,'Booking not found');
  const charging=await ChargingSession.findOne({bookingId}).session(session).lean();
  if(charging&&['driverId','hostId','chargerId','vehicleId'].some(k=>!same(charging[k],booking[k])))throw bookingError(409,'Charging binding requires review');
  const owner=host&&await User.findById(host.userId).session(session).lean();
  const driver=await User.findById(booking.driverId).session(session).lean();
  const charger=await Charger.findById(booking.chargerId).session(session).lean();
  const vehicle=await Vehicle.findById(booking.vehicleId).session(session).lean();
  const eligible=eligibleForSessionStart({booking,host,owner,driver,charger,vehicle,now});
  const authorization=charging&&await ChargingAuthorization.findById(charging._id).select('expiresAt attempts issues consumedAt sessionRevision').session(session).lean();
  const readings=charging?await MeterReading.find({sessionId:charging._id,chargerId:booking.chargerId,submittedBy:host?.userId}).select('readingType readingWh recordedAt verificationStatus sessionId chargerId submittedBy verifiedBy verifiedAt source').limit(31).session(session).lean():[];
  const hints=recoveryHints({charging,booking,role,eligible,authorization,readings,now:+now});
  const meter=stoppedMeter(charging,booking,host?.userId,readings,now);
  return {booking:{id:String(booking._id),status:booking.status,revision:booking.revision,startsAt:booking.startsAt,endsAt:booking.endsAt},role,session:charging?publicSession(charging):null,...hints,...(meter?{meter}:{})};
 },{readConcern:{level:'snapshot'}});
}
