import mongoose from 'mongoose';
const schema=new mongoose.Schema({
  recipientId:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,immutable:true},
  eventId:{type:String,required:true,immutable:true},
  bookingId:{type:mongoose.Schema.Types.ObjectId,ref:'Booking',required:true,immutable:true},
  bookingStatus:{type:String,enum:['requested','confirmed','rejected','cancelled','expired'],required:true,immutable:true},
  audience:{type:String,enum:['driver','host'],required:true,immutable:true},
  readAt:{type:Date,default:null},
},{timestamps:true,collection:'notifications',strict:'throw'});
schema.index({recipientId:1,eventId:1},{unique:true});
schema.index({recipientId:1,createdAt:-1,_id:-1});
schema.index({recipientId:1,readAt:1,createdAt:-1,_id:-1});
export default mongoose.model('Notification',schema);
