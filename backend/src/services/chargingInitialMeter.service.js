import mongoose from 'mongoose';
import ChargingSession from '../models/chargingSession.model.js';
import ChargingAuthorization from '../models/chargingAuthorization.model.js';
import MeterReading from '../models/meterReading.model.js';
import MeterEvidence from '../models/meterEvidence.model.js';
import Host from '../models/host.model.js';
import {bookingError} from '../utils/bookingReservation.js';
import {SESSION_STATUS as S} from '../utils/chargingSession.js';
import {loadAuthorizationContext} from './chargingAuthorization.service.js';
import {sanitizeMeterImage,verifyStoredMeterImage} from '../utils/chargingMeterImage.js';
import {requireConsumedAuthorization,validateInitialSubmission,validateEvidenceBinding} from '../utils/chargingMeterEvidence.js';
async function context(auth,id,revision,role,session){
  const c=await loadAuthorizationContext(auth,id,revision,role,session);
  if(c.charging.status!==S.AWAITING_AUTHORIZATION) throw bookingError(409,'Meter verification not pending');
  const authorization=await ChargingAuthorization.findById(id).session(session).lean();
  requireConsumedAuthorization(authorization,revision,c.now);
  return c;
}
// Internal service only: upload routes, image decoding and safe presentation are not exposed.
// Evidence is now decoded and sanitized internally; HTTP presentation is still not exposed.
export async function submitInitialReading(auth,id,revision,readingWh,bytes){
  const prepared=await sanitizeMeterImage(bytes);
  return mongoose.connection.transaction(async session=>{
    const {charging,now}=await context(auth,id,revision,'host',session);
    const previous=await MeterReading.find({sessionId:id,readingType:'initial'}).select('verificationStatus').limit(3).session(session).lean();
    validateInitialSubmission(readingWh,previous);
    const [evidence]=await MeterEvidence.create([{...prepared,sessionId:id,chargerId:charging.chargerId,submittedBy:auth.userId}],{session});
    const [reading]=await MeterReading.create([{sessionId:id,chargerId:charging.chargerId,submittedBy:auth.userId,readingType:'initial',readingWh,source:'manual',evidenceId:String(evidence._id),recordedAt:new Date(now)}],{session});
    return {readingId:String(reading._id),digest:evidence.digest,revision};
  });
}
async function pendingReading(auth,id,revision,readingId,session){
  const {charging,now}=await context(auth,id,revision,'driver',session);
  if(!mongoose.isObjectIdOrHexString(readingId)) throw bookingError(400,'Invalid reading reference');
  const reading=await MeterReading.findOne({_id:readingId,sessionId:id,readingType:'initial'}).session(session);
  if(!reading||!mongoose.isObjectIdOrHexString(reading.evidenceId)) throw bookingError(404,'Reading not found');
  const evidence=await MeterEvidence.findById(reading.evidenceId).select('+bytes').session(session);
  const host=await Host.findById(charging.hostId).session(session).lean();
  validateEvidenceBinding(evidence,reading,charging,host?.userId);
  const actual=await verifyStoredMeterImage(evidence);
  return {reading,evidence,now,actual};
}
// Returns untrusted bytes to an internal caller only. A future presentation layer must safely decode them.
// The current internal service returns only versioned, sanitized and integrity-checked PNG bytes.
export async function getPendingInitialEvidence(auth,id,revision,readingId){
  return mongoose.connection.transaction(async session=>{
    const {reading,evidence,actual}=await pendingReading(auth,id,revision,readingId,session);
    return {readingId:String(reading._id),readingWh:reading.readingWh,digest:evidence.digest,mime:actual.mime,bytes:actual.bytes};
  });
}
export async function verifyInitialReading(auth,id,revision,readingId,digest,accepted){
  if(typeof accepted!=='boolean'||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)) throw bookingError(400,'Invalid verification request');
  return mongoose.connection.transaction(async session=>{
    const {reading,evidence,now}=await pendingReading(auth,id,revision,readingId,session);
    if(evidence.digest!==digest) throw bookingError(409,'Evidence changed');
    reading.verificationStatus=accepted?'verified':'disputed';
    reading.verifiedBy=auth.userId;
    reading.verifiedAt=new Date(now);
    await reading.save({session});
    if(accepted){
      const result=await ChargingSession.updateOne({_id:id,revision,status:S.AWAITING_AUTHORIZATION},{$set:{status:S.READY,initialReadingId:reading._id},$inc:{revision:1}},{session,runValidators:true});
      if(result.modifiedCount!==1) throw bookingError(409,'Charging session changed');
    }
    return {readingId:String(reading._id),verified:accepted,revision:accepted?revision+1:revision};
  });
}
