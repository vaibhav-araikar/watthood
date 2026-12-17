import mongoose from 'mongoose';
import {MAX_EVIDENCE_BYTES} from '../utils/chargingMeterEvidence.js';
const ref=model=>({type:mongoose.Schema.Types.ObjectId,ref:model,required:true,immutable:true});
const schema=new mongoose.Schema({
  sessionId:ref('ChargingSession'),chargerId:ref('Charger'),submittedBy:ref('User'),
  sanitizerVersion:{type:Number,enum:[1],required:true,immutable:true},
  bytes:{type:Buffer,required:true,immutable:true,select:false,validate:v=>Buffer.isBuffer(v)&&v.length>=12&&v.length<=MAX_EVIDENCE_BYTES},
  mime:{type:String,enum:['image/jpeg','image/png'],required:true,immutable:true},
  digest:{type:String,match:/^[a-f0-9]{64}$/,required:true,immutable:true},
},{timestamps:true,collection:'meterEvidence',strict:'throw',toJSON:{transform:(_doc,value)=>{delete value.bytes;return value;}}});
schema.index({sessionId:1,createdAt:1});
export default mongoose.model('MeterEvidence',schema);
