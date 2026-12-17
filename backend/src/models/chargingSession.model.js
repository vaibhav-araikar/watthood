import mongoose from 'mongoose';
import { SESSION_STATUS as S, OCCUPIED_SESSION_STATES, validDate, validReadingWh } from '../utils/chargingSession.js';
const ref=(model,required=true)=>({type:mongoose.Schema.Types.ObjectId,ref:model,required,immutable:required});
const integer=(required=false)=>({type:Number,required,min:0,validate:value=>(!required&&value===null)||validReadingWh(value),default:required?undefined:null});
const schema=new mongoose.Schema({
  bookingId:ref('Booking'),driverId:ref('User'),hostId:ref('Host'),chargerId:ref('Charger'),vehicleId:ref('Vehicle'),
  status:{type:String,enum:Object.values(S),default:S.AWAITING_ARRIVAL,required:true},
  checkedInAt:{type:Date,default:null},startedAt:{type:Date,default:null},endedAt:{type:Date,default:null},
  initialReadingId:ref('MeterReading',false),finalReadingId:ref('MeterReading',false),
  energyConsumedWh:integer(),electricityCostPaise:integer(),platformFeePaise:integer(),
  pricePerKWhPaise:{type:Number,min:1,max:10000,required:true,immutable:true,validate:Number.isSafeInteger},
  powerKW:{type:Number,min:0.1,max:500,required:true,immutable:true},
  currency:{type:String,enum:['INR'],default:'INR',immutable:true},
  revision:{...integer(true),default:0},
},{timestamps:true,collection:'chargingSessions',strict:'throw'});
schema.pre('validate',function(){
  const {checkedInAt,startedAt,endedAt,status}=this;
  if(startedAt&&(!validDate(checkedInAt)||startedAt<checkedInAt)) this.invalidate('startedAt','Invalid start chronology');
  if(endedAt&&(!validDate(startedAt)||endedAt<startedAt)) this.invalidate('endedAt','Invalid end chronology');
  if([S.CHECKED_IN,S.AWAITING_AUTHORIZATION,S.READY,...OCCUPIED_SESSION_STATES,S.COMPLETED].includes(status)&&!validDate(checkedInAt)) this.invalidate('checkedInAt','Check-in required');
  if([...OCCUPIED_SESSION_STATES,S.COMPLETED].includes(status)&&(!validDate(startedAt)||!this.initialReadingId)) this.invalidate('startedAt','Start and initial reading required');
  if([S.AWAITING_FINAL,S.COMPLETED].includes(status)&&!validDate(endedAt)) this.invalidate('endedAt','End required');
  if(status===S.COMPLETED&&(!this.finalReadingId||String(this.finalReadingId)===String(this.initialReadingId)||!validReadingWh(this.energyConsumedWh)||!validReadingWh(this.electricityCostPaise))) this.invalidate('finalReadingId','Distinct final reading and calculated amounts required');
  if(status!==S.COMPLETED&&(this.energyConsumedWh!=null||this.electricityCostPaise!=null||this.platformFeePaise!=null)) this.invalidate('electricityCostPaise','Final amounts require completion');
});
schema.index({bookingId:1},{unique:true});
// Keep disputed or awaiting-verification chargers occupied until a safe resolution is implemented.
schema.index({chargerId:1},{unique:true,partialFilterExpression:{status:{$in:OCCUPIED_SESSION_STATES}}});
schema.index({driverId:1,createdAt:-1});
schema.index({hostId:1,createdAt:-1});
export default mongoose.model('ChargingSession',schema);
