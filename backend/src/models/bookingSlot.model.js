import mongoose from 'mongoose';
import { SLOT_MS } from '../utils/booking.js';
// A row represents one held slot. Release rows transactionally on terminal transitions.
// Do not use TTL deletion: confirmed reservations must never silently disappear.
const schema=new mongoose.Schema({
  bookingId:{type:mongoose.Schema.Types.ObjectId,ref:'Booking',required:true,immutable:true},
  chargerId:{type:mongoose.Schema.Types.ObjectId,ref:'Charger',required:true,immutable:true},
  startsAt:{type:Date,required:true,immutable:true,validate:v=>v instanceof Date && Number.isFinite(v.getTime()) && v.getTime()%SLOT_MS===0},
},{timestamps:true,collection:'bookingSlots',strict:'throw'});
schema.index({chargerId:1,startsAt:1},{unique:true});
schema.index({bookingId:1});
export default mongoose.model('BookingSlot',schema);
