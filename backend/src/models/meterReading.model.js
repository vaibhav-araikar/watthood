import mongoose from 'mongoose';
import { validReadingWh, validDate } from '../utils/chargingSession.js';
const ref=(model)=>({type:mongoose.Schema.Types.ObjectId,ref:model,required:true,immutable:true});
const schema=new mongoose.Schema({
  sessionId:ref('ChargingSession'),chargerId:ref('Charger'),submittedBy:ref('User'),
  readingType:{type:String,enum:['initial','intermediate','final'],required:true,immutable:true},
  readingWh:{type:Number,required:true,immutable:true,validate:validReadingWh},
  source:{type:String,enum:['manual'],default:'manual',required:true,immutable:true},
  // Opaque evidence reference only. Upload, ownership and storage validation are future work.
  evidenceId:{type:String,required:true,immutable:true,match:/^[A-Za-z0-9_-]{16,128}$/},
  recordedAt:{type:Date,required:true,immutable:true,validate:validDate},
  verificationStatus:{type:String,enum:['pending','verified','disputed'],default:'pending',required:true},
  verifiedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  verifiedAt:{type:Date,default:null},
},{timestamps:true,collection:'meterReadings',strict:'throw'});
schema.pre('validate',function(){
  if(this.verificationStatus==='pending'&&(this.verifiedBy||this.verifiedAt)) this.invalidate('verifiedBy','Pending reading cannot have a verifier');
  if(this.verificationStatus!=='pending'&&(!this.verifiedBy||String(this.verifiedBy)===String(this.submittedBy)||!validDate(this.verifiedAt)||this.verifiedAt<this.recordedAt)) this.invalidate('verifiedBy','Independent verifier and valid timestamp required');
});
// Multiple pending attempts may exist; only one initial/final reading may be verified.
schema.index({sessionId:1,readingType:1},{unique:true,partialFilterExpression:{readingType:{$in:['initial','final']},verificationStatus:'verified'}});
schema.index({sessionId:1,recordedAt:1});
export default mongoose.model('MeterReading',schema);
