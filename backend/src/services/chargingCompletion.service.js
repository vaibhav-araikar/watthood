import mongoose from 'mongoose';
import ChargingSession from '../models/chargingSession.model.js';
import Booking from '../models/booking.model.js';
import BookingSlot from '../models/bookingSlot.model.js';
import Charger from '../models/charger.model.js';
import MeterReading from '../models/meterReading.model.js';
import MeterEvidence from '../models/meterEvidence.model.js';
import {bookingError} from '../utils/bookingReservation.js';
import {validateHeldSlots} from '../utils/bookingSafety.js';
import {verifyStoredMeterImage} from '../utils/chargingMeterImage.js';
import {completionAmounts} from '../utils/chargingCompletion.js';
import {OCCUPIED_SESSION_STATES} from '../utils/chargingSession.js';
import {loadOccupiedMeterContext} from './chargingProgress.service.js';
// Internal participant operation; records electricity subtotal, not payment or hardware shutdown.
export async function completeCharging(auth,id,revision){
  return mongoose.connection.transaction(async session=>{
    const {charging,host,initial,latest,now}=await loadOccupiedMeterContext(auth,id,revision,'either',session,'awaiting_final_verification');
    const fail=()=>{throw bookingError(409,'Completion state changed');};
    if(!mongoose.isObjectIdOrHexString(charging.finalReadingId))fail();
    const final=await MeterReading.findById(charging.finalReadingId).session(session).lean();
    if(!final||!mongoose.isObjectIdOrHexString(final.evidenceId)||!mongoose.isObjectIdOrHexString(initial.evidenceId))fail();
    const initialEvidence=await MeterEvidence.findById(initial.evidenceId).select('+bytes').session(session);
    const finalEvidence=await MeterEvidence.findById(final.evidenceId).select('+bytes').session(session);
    const {durationSeconds,...amounts}=completionAmounts({charging,initial,latest,final,initialEvidence,finalEvidence,hostUserId:host.userId,now});
    await verifyStoredMeterImage(initialEvidence);await verifyStoredMeterImage(finalEvidence);
    const booking=await Booking.findById(charging.bookingId).session(session).lean();
    const held=await BookingSlot.find({bookingId:booking._id}).session(session).lean();
    const count=validateHeldSlots(booking,held);
    if(await ChargingSession.exists({_id:{$ne:charging._id},chargerId:charging.chargerId,status:{$in:OCCUPIED_SESSION_STATES}}).session(session))fail();
    const charger=await Charger.findById(charging.chargerId).session(session).lean();
    // Do not enable scheduled bookings or change administrative approval flags.
    const nextAvailability=charger.acceptScheduledBookings===true?'available':'offline';
    const completed=await ChargingSession.updateOne({_id:id,status:'awaiting_final_verification',revision},{$set:{status:'completed',...amounts},$inc:{revision:1}},{session,runValidators:true});
    if(completed.modifiedCount!==1)fail();
    const booked=await Booking.updateOne({_id:booking._id,status:'in_progress',revision:booking.revision},{$set:{status:'completed'},$inc:{revision:1}},{session,runValidators:true});
    if(booked.modifiedCount!==1)fail();
    const released=await Charger.updateOne({_id:charger._id,status:'approved',archivedAt:null,availabilityStatus:'occupied'},{$set:{availabilityStatus:nextAvailability}},{session,runValidators:true});
    if(released.modifiedCount!==1)fail();
    const removed=await BookingSlot.deleteMany({bookingId:booking._id,chargerId:charger._id},{session});
    if(removed.deletedCount!==count)fail();
    // Frozen pending intermediate readings remain immutable audit records, never used in subtotal.
    return {id:String(id),status:'completed',revision:revision+1,...amounts,durationSeconds,availabilityStatus:nextAvailability};
  });
}
