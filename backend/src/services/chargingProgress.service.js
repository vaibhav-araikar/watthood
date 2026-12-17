import mongoose from 'mongoose';
import ChargingSession from '../models/chargingSession.model.js';
import Booking from '../models/booking.model.js';
import Charger from '../models/charger.model.js';
import Host from '../models/host.model.js';
import User from '../models/user.model.js';
import AuthSession from '../models/authSession.model.js';
import MeterReading from '../models/meterReading.model.js';
import MeterEvidence from '../models/meterEvidence.model.js';
import {bookingError} from '../utils/bookingReservation.js';
import {sanitizeMeterImage,verifyStoredMeterImage} from '../utils/chargingMeterImage.js';
import {calculateProgress,validateProgressReading,validateIntermediateHistory,validateIntermediateEvidence,MAX_INTERMEDIATE_READINGS} from '../utils/chargingProgress.js';
const same=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
const lock=async(M,filter,session)=>{const r=await M.updateOne(filter,{$inc:{__v:1}},{session,timestamps:false});if(r.modifiedCount!==1)throw bookingError(409,'Active session changed');};
export async function loadOccupiedMeterContext(auth,id,revision,role,session,expectedStatus='in_progress'){
  if(!['in_progress','awaiting_final_verification'].includes(expectedStatus))throw bookingError(409,'Unsupported meter state');
  if(auth?.scope!=='account'||!mongoose.isObjectIdOrHexString(auth.userId)||!mongoose.isObjectIdOrHexString(auth.sessionId))throw bookingError(401,'Account session required');
  if(!mongoose.isObjectIdOrHexString(id)||!Number.isSafeInteger(revision)||revision<0)throw bookingError(400,'Invalid request');
  const now=new Date(),charging=await ChargingSession.findById(id).session(session).lean();
  if(!charging)throw bookingError(404,'Session not found');
  const host=await Host.findById(charging.hostId).session(session).lean();
  if(!host||!((role!=='host'&&same(auth.userId,charging.driverId))||(role!=='driver'&&same(auth.userId,host.userId))))throw bookingError(404,'Session not found');
  if(charging.status!==expectedStatus||charging.revision!==revision)throw bookingError(409,'Session changed');
  const booking=await Booking.findById(charging.bookingId).session(session).lean();
  if(!booking||booking.status!=='in_progress'||['driverId','hostId','chargerId','vehicleId'].some(k=>!same(booking[k],charging[k]))||booking.pricePerKWhPaise!==charging.pricePerKWhPaise||booking.powerKW!==charging.powerKW)throw bookingError(409,'Booking changed');
  await lock(User,{_id:charging.driverId,accountStatus:'active',emailVerifiedAt:{$type:'date'}},session);
  await lock(User,{_id:host.userId,accountStatus:'active',role:'verified_host',emailVerifiedAt:{$type:'date'}},session);
  await lock(AuthSession,{_id:auth.sessionId,userId:auth.userId,revokedAt:null,expiresAt:{$gt:now}},session);
  await lock(Booking,{_id:booking._id,status:'in_progress',revision:booking.revision},session);
  await lock(Host,{_id:host._id,status:'approved'},session);
  await lock(Charger,{_id:charging.chargerId,status:'approved',availabilityStatus:'occupied',archivedAt:null},session);
  await lock(ChargingSession,{_id:id,status:expectedStatus,revision},session);
  const initial=await MeterReading.findOne({_id:charging.initialReadingId,sessionId:id,chargerId:charging.chargerId,readingType:'initial',source:'manual',verificationStatus:'verified',verifiedBy:charging.driverId,submittedBy:host.userId}).session(session).lean();
  if(!initial)throw bookingError(409,'Verified baseline missing');
  const latest=await MeterReading.findOne({sessionId:id,chargerId:charging.chargerId,readingType:'intermediate',source:'manual',verificationStatus:'verified',verifiedBy:charging.driverId,submittedBy:host.userId}).sort({recordedAt:-1,_id:-1}).session(session).lean()||initial;
  return {charging,host,initial,latest,now};
}
async function advance(id,revision,session){const r=await ChargingSession.updateOne({_id:id,status:'in_progress',revision},{$inc:{revision:1}},{session,runValidators:true});if(r.modifiedCount!==1)throw bookingError(409,'Session changed');}
export async function submitIntermediateReading(auth,id,revision,readingWh,bytes){
  const prepared=await sanitizeMeterImage(bytes);
  return mongoose.connection.transaction(async session=>{
    const {charging,initial,latest,now}=await loadOccupiedMeterContext(auth,id,revision,'host',session);
    const rows=await MeterReading.find({sessionId:id,readingType:'intermediate'}).select('verificationStatus').limit(MAX_INTERMEDIATE_READINGS).session(session).lean();
    validateIntermediateHistory(rows);validateProgressReading({readingWh,previous:latest,startedAt:charging.startedAt,now,powerKW:charging.powerKW});
    validateProgressReading({readingWh,previous:initial,startedAt:charging.startedAt,now,powerKW:charging.powerKW});
    const [e]=await MeterEvidence.create([{...prepared,sessionId:id,chargerId:charging.chargerId,submittedBy:auth.userId}],{session});
    const [r]=await MeterReading.create([{sessionId:id,chargerId:charging.chargerId,submittedBy:auth.userId,readingType:'intermediate',readingWh,source:'manual',evidenceId:String(e._id),recordedAt:now}],{session});
    await advance(id,revision,session);return {readingId:String(r._id),digest:e.digest,revision:revision+1};
  });
}
async function pending(auth,id,revision,readingId,session){
  const c=await loadOccupiedMeterContext(auth,id,revision,'driver',session);
  if(!mongoose.isObjectIdOrHexString(readingId))throw bookingError(400,'Invalid reading');
  const reading=await MeterReading.findOne({_id:readingId,sessionId:id,readingType:'intermediate',verificationStatus:'pending'}).session(session);
  if(!reading||!mongoose.isObjectIdOrHexString(reading.evidenceId))throw bookingError(404,'Reading not found');
  const evidence=await MeterEvidence.findById(reading.evidenceId).select('+bytes').session(session);
  validateIntermediateEvidence(evidence,reading,c.charging,c.host.userId);
  const actual=await verifyStoredMeterImage(evidence);return {...c,reading,evidence,actual};
}
export async function getIntermediateEvidence(auth,id,revision,readingId){return mongoose.connection.transaction(async session=>{const {reading,evidence,actual}=await pending(auth,id,revision,readingId,session);return {readingId:String(reading._id),readingWh:reading.readingWh,digest:evidence.digest,mime:actual.mime,bytes:actual.bytes};});}
export async function verifyIntermediateReading(auth,id,revision,readingId,digest,accepted){
  if(typeof accepted!=='boolean'||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw bookingError(400,'Invalid verification request');
  return mongoose.connection.transaction(async session=>{
    const {charging,initial,latest,now,reading,evidence}=await pending(auth,id,revision,readingId,session);
    if(evidence.digest!==digest)throw bookingError(409,'Evidence changed');
    if(accepted)validateProgressReading({readingWh:reading.readingWh,previous:latest,startedAt:charging.startedAt,now:reading.recordedAt,powerKW:charging.powerKW});
    if(accepted)validateProgressReading({readingWh:reading.readingWh,previous:initial,startedAt:charging.startedAt,now:reading.recordedAt,powerKW:charging.powerKW});
    reading.verificationStatus=accepted?'verified':'disputed';reading.verifiedBy=auth.userId;reading.verifiedAt=now;await reading.save({session});
    await advance(id,revision,session);return {readingId:String(reading._id),verified:accepted,revision:revision+1};
  });
}
// Internal participant-only snapshot. No evidence or private account fields returned.
export async function getChargingProgress(auth,id,revision){return mongoose.connection.transaction(async session=>{
  const {charging,initial,latest,now}=await loadOccupiedMeterContext(auth,id,revision,'either',session);
  return {id:String(charging._id),status:charging.status,revision,initialReadingWh:initial.readingWh,latestReadingWh:latest.readingWh,latestRecordedAt:latest.recordedAt,pricePerKWhPaise:charging.pricePerKWhPaise,powerKW:charging.powerKW,...calculateProgress(initial.readingWh,latest.readingWh,charging.startedAt,now,charging.pricePerKWhPaise)};
});}
