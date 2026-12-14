import mongoose from 'mongoose';
// Append-only disclosure audit. Never store address, coordinates or tokens here.
const schema=new mongoose.Schema({
  bookingId:{type:mongoose.Schema.Types.ObjectId,required:true},
  driverId:{type:mongoose.Schema.Types.ObjectId,required:true},
  chargerId:{type:mongoose.Schema.Types.ObjectId,required:true},
  sessionId:{type:mongoose.Schema.Types.ObjectId,required:true},
},{timestamps:{createdAt:true,updatedAt:false},collection:'bookingLocationAccessLogs',strict:'throw'});
schema.index({bookingId:1,createdAt:-1});
export default mongoose.model('BookingLocationAccess',schema);
