import {bookingVoice} from '../utils/bookingVoice.js';
import mongoose from 'mongoose';
import ChargingSession from '../models/chargingSession.model.js';
import MeterReading from '../models/meterReading.model.js';
import MeterEvidence from '../models/meterEvidence.model.js';
import {bookingError} from '../utils/bookingReservation.js';
import {sanitizeMeterImage,verifyStoredMeterImage} from '../utils/chargingMeterImage.js';
import {loadOccupiedMeterContext} from './chargingProgress.service.js';
import {validateStopTime,validateFinalValue,validateFinalHistory,validateFinalEvidence,MAX_FINAL_SUBMISSIONS} from '../utils/chargingFinalMeter.js';
const FINAL='awaiting_final_verification';
async function advance(id,revision,status,fields,session){
  const r=await ChargingSession.updateOne({_id:id,status,revision},{$set:fields,$inc:{revision:1}},{session,runValidators:true});
  if(r.modifiedCount!==1)throw bookingError(409,'Session changed');
}
// Records an application-level stop, not physical charger shutdown. Pending intermediate
// readings are retained as audit evidence, frozen by the status transition, and never billed.
export async function stopCharging(auth,id,revision){
  const result=await mongoose.connection.transaction(async session=>{
    const {charging,latest,now}=await loadOccupiedMeterContext(auth,id,revision,'either',session);
    validateStopTime(charging,latest,now);
    await advance(id,revision,'in_progress',{status:FINAL,endedAt:now},session);
    return {bookingId:String(charging.bookingId),response:{id:String(id),status:FINAL,endedAt:now,revision:revision+1}};
  });
  bookingVoice.close(result.bookingId);
  return result.response;
}
async function context(auth,id,revision,role,session){
  const c=await loadOccupiedMeterContext(auth,id,revision,role,session,FINAL);
  if(c.charging.finalReadingId!=null)throw bookingError(409,'Final reading already verified');
  return c;
}
export async function submitFinalReading(auth,id,revision,readingWh,bytes){
  const prepared=await sanitizeMeterImage(bytes);
  return mongoose.connection.transaction(async session=>{
    const {charging,initial,latest,now}=await context(auth,id,revision,'host',session);
    const rows=await MeterReading.find({sessionId:id,readingType:'final'}).select('verificationStatus').limit(MAX_FINAL_SUBMISSIONS).session(session).lean();
    validateFinalHistory(rows,charging);validateFinalValue(charging,initial,latest,readingWh,now);
    const [e]=await MeterEvidence.create([{...prepared,sessionId:id,chargerId:charging.chargerId,submittedBy:auth.userId}],{session});
    const [r]=await MeterReading.create([{sessionId:id,chargerId:charging.chargerId,submittedBy:auth.userId,readingType:'final',readingWh,source:'manual',evidenceId:String(e._id),recordedAt:now}],{session});
    await advance(id,revision,FINAL,{},session);return {readingId:String(r._id),digest:e.digest,revision:revision+1};
  });
}
async function pending(auth,id,revision,readingId,session){
  const c=await context(auth,id,revision,'driver',session);
  if(!mongoose.isObjectIdOrHexString(readingId))throw bookingError(400,'Invalid reading');
  const reading=await MeterReading.findOne({_id:readingId,sessionId:id,readingType:'final',verificationStatus:'pending'}).session(session);
  if(!reading||!mongoose.isObjectIdOrHexString(reading.evidenceId))throw bookingError(404,'Reading not found');
  const evidence=await MeterEvidence.findById(reading.evidenceId).select('+bytes').session(session);
  validateFinalEvidence(evidence,reading,c.charging,c.host.userId);
  const actual=await verifyStoredMeterImage(evidence);return {...c,reading,evidence,actual};
}
export async function getFinalEvidence(auth,id,revision,readingId){return mongoose.connection.transaction(async session=>{const {reading,evidence,actual}=await pending(auth,id,revision,readingId,session);return {readingId:String(reading._id),readingWh:reading.readingWh,digest:evidence.digest,mime:actual.mime,bytes:actual.bytes};});}
export async function verifyFinalReading(auth,id,revision,readingId,digest,accepted){
  if(typeof accepted!=='boolean'||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))throw bookingError(400,'Invalid verification request');
  return mongoose.connection.transaction(async session=>{
    const {charging,initial,latest,now,reading,evidence}=await pending(auth,id,revision,readingId,session);
    if(evidence.digest!==digest)throw bookingError(409,'Evidence changed');
    if(accepted)validateFinalValue(charging,initial,latest,reading.readingWh,now);
    reading.verificationStatus=accepted?'verified':'disputed';reading.verifiedBy=auth.userId;reading.verifiedAt=now;await reading.save({session});
    const fields=accepted?{finalReadingId:reading._id}:{};
    if(!accepted&&await MeterReading.countDocuments({sessionId:id,readingType:'final'}).session(session)>=MAX_FINAL_SUBMISSIONS)fields.status='disputed';
    await advance(id,revision,FINAL,fields,session);
    return {readingId:String(reading._id),verified:accepted,status:fields.status||FINAL,revision:revision+1};
  });
}
