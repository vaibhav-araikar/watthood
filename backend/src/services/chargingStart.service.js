import mongoose from 'mongoose';
import Booking from '../models/booking.model.js';
import BookingSlot from '../models/bookingSlot.model.js';
import Charger from '../models/charger.model.js';
import ChargingSession from '../models/chargingSession.model.js';
import ChargingAuthorization from '../models/chargingAuthorization.model.js';
import MeterReading from '../models/meterReading.model.js';
import MeterEvidence from '../models/meterEvidence.model.js';
import {bookingError,hasUniqueIndex} from '../utils/bookingReservation.js';
import {SESSION_STATUS as S,OCCUPIED_SESSION_STATES} from '../utils/chargingSession.js';
import {hasOccupancyIndex,validateStart} from '../utils/chargingStart.js';
import {verifyStoredMeterImage} from '../utils/chargingMeterImage.js';
import {loadAuthorizationContext} from './chargingAuthorization.service.js';
// Internal host operation only. Records an application session, not hardware energization.
export async function startCharging(auth,id,revision){
  const [sessions,slots]=await Promise.all([ChargingSession.collection.indexes(),BookingSlot.collection.indexes()]);
  if(!hasUniqueIndex(sessions,{bookingId:1})||!hasOccupancyIndex(sessions)||!hasUniqueIndex(slots,{chargerId:1,startsAt:1})) throw bookingError(503,'Required charging indexes missing');
  try {
    return await mongoose.connection.transaction(async session=>{
      const {charging,booking,host,charger}=await loadAuthorizationContext(auth,id,revision,'host',session,[S.READY]);
      const authorization=await ChargingAuthorization.findById(id).session(session).lean();
      const reading=await MeterReading.findById(charging.initialReadingId).session(session).lean();
      const evidence=reading&&mongoose.isObjectIdOrHexString(reading.evidenceId)?await MeterEvidence.findById(reading.evidenceId).select('+bytes').session(session):null;
      const held=await BookingSlot.find({bookingId:booking._id}).session(session).lean();
      await verifyStoredMeterImage(evidence);
      const now=new Date();
      const update=validateStart({charging,booking,host,authorization,reading,evidence,held,now});
      if(await ChargingSession.exists({chargerId:charger._id,status:{$in:OCCUPIED_SESSION_STATES}}).session(session)) throw bookingError(409,'Charger already occupied');
      const updated=await ChargingSession.updateOne({_id:id,status:S.READY,revision},{$set:update,$inc:{revision:1}},{session,runValidators:true});
      if(updated.modifiedCount!==1) throw bookingError(409,'Charging session changed');
      const booked=await Booking.updateOne({_id:booking._id,status:'confirmed',revision:booking.revision},{$set:{status:'in_progress'},$inc:{revision:1}},{session,runValidators:true});
      if(booked.modifiedCount!==1) throw bookingError(409,'Booking changed');
      const occupied=await Charger.updateOne({_id:charger._id,status:'approved',availabilityStatus:'available',archivedAt:null},{$set:{availabilityStatus:'occupied'}},{session,runValidators:true});
      if(occupied.modifiedCount!==1) throw bookingError(409,'Charger availability changed');
      return {id:String(charging._id),status:S.IN_PROGRESS,revision:revision+1,startedAt:now};
    });
  } catch(error){if(error?.code===11000) throw bookingError(409,'Charger already occupied');throw error;}
}
