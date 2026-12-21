import mongoose from 'mongoose';
import { reason } from '../utils/bookingReconciliation.js';

// One internal receipt per booking. No participant or evidence fields.
const schema = new mongoose.Schema({
  _id:{ type:mongoose.Schema.Types.ObjectId,ref:'Booking',required:true,immutable:true },
  revision:{ type:Number,required:true,min:2,validate:Number.isSafeInteger,immutable:true },
  endsAt:{ type:Date,required:true,immutable:true },
  reconciledAt:{ type:Date,required:true,immutable:true },
  reason:{ type:String,required:true,enum:[reason],immutable:true },
  releasedSlots:{ type:Number,required:true,min:1,max:16,validate:Number.isInteger,immutable:true },
  sessionCancelled:{ type:Boolean,required:true,immutable:true }
},{ collection:'bookingReconciliations',strict:'throw',versionKey:false,autoCreate:false,autoIndex:false,
  toJSON:{ transform:() => ({}) } });
function deny() { throw new Error('Reconciliation receipts are append-only'); }
schema.pre('save',function () { if (!this.isNew) deny(); });
schema.pre(['updateOne','updateMany','replaceOne','findOneAndUpdate','findOneAndReplace',
  'findOneAndDelete','deleteOne','deleteMany','bulkWrite','insertMany'],deny);
schema.pre('deleteOne',{ document:true,query:false },deny);
export default mongoose.model('BookingReconciliation',schema);
