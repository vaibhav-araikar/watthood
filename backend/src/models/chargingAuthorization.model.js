import mongoose from 'mongoose';
// One persistent record per session. Do not TTL-delete: issue limits and consumption must survive expiry.
const schema = new mongoose.Schema({
  _id:{type:mongoose.Schema.Types.ObjectId,ref:'ChargingSession',required:true},
  digest:{type:String,required:true,match:/^[a-f0-9]{64}$/,select:false},
  expiresAt:{type:Number,required:true,min:0,validate:Number.isSafeInteger},
  attempts:{type:Number,required:true,min:0,max:5,validate:Number.isSafeInteger},
  consumedAt:{type:Number,default:null,validate:v=>v===null||(Number.isSafeInteger(v)&&v>=0)},
  issues:{type:Number,required:true,min:1,max:3,validate:Number.isSafeInteger},
  sessionRevision:{type:Number,required:true,min:0,validate:Number.isSafeInteger},
},{timestamps:true,collection:'chargingAuthorizations',strict:'throw',toJSON:{transform:(_doc,value)=>{delete value.digest;return value;}}});
export default mongoose.model('ChargingAuthorization',schema);
