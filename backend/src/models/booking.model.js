import mongoose from 'mongoose';
import { BOOKING_STATUS } from '@watthood/shared';
import { CONNECTOR_TYPES } from './vehicle.model.js';
import { validInterval } from '../utils/booking.js';
const ref = model => ({type:mongoose.Schema.Types.ObjectId, ref:model, required:true, immutable:true});
const schema = new mongoose.Schema({
  driverId:ref('User'), hostId:ref('Host'), chargerId:ref('Charger'), vehicleId:ref('Vehicle'),
  idempotencyKey:{type:String,required:true,immutable:true,match:/^[A-Za-z0-9_-]{16,80}$/},
  connector:{type:String,enum:CONNECTOR_TYPES.filter(x=>x!=='other'),required:true,immutable:true},
  startsAt:{type:Date,required:true,immutable:true},
  endsAt:{type:Date,required:true,immutable:true},
  responseDeadline:{type:Date,required:true,immutable:true},
  status:{type:String,enum:Object.values(BOOKING_STATUS),default:BOOKING_STATUS.REQUESTED,required:true},
  pricePerKWhPaise:{type:Number,min:1,max:10000,validate:Number.isSafeInteger,required:true,immutable:true},
  powerKW:{type:Number,min:0.1,max:500,required:true,immutable:true},
  currency:{type:String,enum:['INR'],default:'INR',immutable:true},
  safetyCancelledBy:{type:mongoose.Schema.Types.ObjectId,ref:'Admin',default:undefined},
  revision:{type:Number,min:0,default:0,validate:Number.isSafeInteger},
},{timestamps:true,collection:'bookings',strict:'throw'});
schema.pre('validate', function(){
  if(!validInterval(this.startsAt,this.endsAt)) this.invalidate('endsAt','Invalid booking interval');
  if(!(this.responseDeadline instanceof Date) || !Number.isFinite(this.responseDeadline.getTime()) || this.responseDeadline>this.startsAt) this.invalidate('responseDeadline','Invalid response deadline');
});
schema.index({driverId:1,idempotencyKey:1},{unique:true,partialFilterExpression:{idempotencyKey:{$type:'string'}}});
schema.index({driverId:1,createdAt:-1});
schema.index({hostId:1,createdAt:-1});
schema.index({status:1,responseDeadline:1});
schema.index({driverId:1,status:1});
schema.index({hostId:1,status:1});
schema.index({chargerId:1,status:1});
export default mongoose.model('Booking',schema);
