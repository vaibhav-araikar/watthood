import express from 'express';
import {mountBookingContact} from './bookingContact.routes.js';
import mongoose from 'mongoose';
import Booking from '../models/booking.model.js';
import rateLimit from 'express-rate-limit';
import { discloseBookingLocation } from '../services/bookingLocation.service.js';
import { reserveBooking } from '../services/bookingReservation.service.js';
import { changeBookingLifecycle } from '../services/bookingLifecycle.service.js';
import { parseHistoryQuery, historyCursor, historyFilter } from '../utils/bookingHistory.js';
import { bookingApiEnabled, actionBody, publicBooking } from '../utils/bookingApi.js';
import Charger from '../models/charger.model.js';
import Host from '../models/host.model.js';
import User from '../models/user.model.js';
import Vehicle from '../models/vehicle.model.js';
import BookingSlot from '../models/bookingSlot.model.js';
import { authenticate, requireVerifiedAccount, requireRoles } from '../middleware/auth.middleware.js';
import { chargerReadLimiter } from '../middleware/chargerRateLimit.middleware.js';
import { eligibleForScheduledBooking, compatibleVehicle } from '../utils/booking.js';
import { parseAvailabilityQuery, availableSlots, estimateElectricity } from '../utils/bookingAvailability.js';

const router=express.Router();
router.use((req,res,next)=>{res.set('Cache-Control','no-store');next();});
router.get('/chargers/:id/availability', authenticate, requireVerifiedAccount, requireRoles('driver','pending_host','verified_host'), chargerReadLimiter, async(req,res,next)=>{
  try {
    if(!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.status(400).json({success:false,message:'Invalid charger ID'});
    const now=new Date(), query=parseAvailabilityQuery(req.query,now);
    const charger=await Charger.findById(req.params.id).select('hostId status archivedAt availabilityStatus acceptScheduledBookings locationVerified locationVerifiedAt locationConfirmedAt confirmsSafeAccess location connectorTypes configuration powerKW pricePerKWhPaise').lean();
    const unavailable=()=>res.status(404).json({success:false,message:'Charger unavailable for scheduled bookings'});
    if(!charger) return unavailable();
    const host=await Host.findById(charger.hostId).select('userId status').lean();
    const owner=host && await User.findById(host.userId).select('role accountStatus emailVerifiedAt').lean();
    if(!eligibleForScheduledBooking({charger,host,owner,driver:req.user})) return unavailable();
    const vehicle=await Vehicle.findOne({_id:query.vehicleId,userId:req.user._id,archivedAt:null}).select('userId archivedAt connectorTypes').lean();
    if(!compatibleVehicle(vehicle,req.user._id,charger,query.connector)) return res.status(400).json({success:false,message:'Vehicle or connector not eligible'});
    const heldSlots=await BookingSlot.find({chargerId:charger._id,startsAt:{$gte:query.startsAt,$lt:query.endsAt}}).select('startsAt -_id').lean();
    const slots=availableSlots({...query,configuration:charger.configuration,heldSlots,now});
    res.json({success:true,data:{slots,slotMinutes:30,
      rate:{powerKW:charger.powerKW,pricePerKWhPaise:charger.pricePerKWhPaise},
      estimatePerSlot:estimateElectricity(charger.powerKW,charger.pricePerKWhPaise,30),bookingEnabled:bookingApiEnabled(process.env,mongoose.connection.name),availabilityIsAdvisory:true}});
  }catch(error){next(error);}
});
// Write and detail routes remain restricted to dedicated integration databases.
const gate=(req,res,next)=>bookingApiEnabled(process.env,mongoose.connection.name)?next():res.status(404).json({success:false,message:'Route not found'});
const account=[authenticate,requireVerifiedAccount,requireRoles('driver','pending_host','verified_host')];
const writeLimiter=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>String(req.auth.userId)});
// History is scoped to the authenticated participant, never a caller-supplied owner.
router.get('/',gate,...account,chargerReadLimiter,async(req,res,next)=>{
  try {
    const query=parseHistoryQuery(req.query);
    let ownerId=req.user._id;
    if(query.as==='host') {
      const host=req.user.role==='verified_host' && await Host.findOne({userId:req.user._id,status:'approved'}).select('_id').lean();
      if(!host) return res.status(403).json({success:false,message:'Host access required'});
      ownerId=host._id;
    }
    const rows=await Booking.find(historyFilter(query,ownerId)).sort({createdAt:-1,_id:-1}).limit(query.limit+1).select('chargerId vehicleId status connector startsAt endsAt responseDeadline revision powerKW pricePerKWhPaise currency createdAt').lean();
    const more=rows.length>query.limit;
    const page=rows.slice(0,query.limit);
    res.json({success:true,data:{bookings:page.map(row=>({...publicBooking(row),createdAt:row.createdAt})),nextCursor:more?historyCursor(page.at(-1)):null}});
  }catch(error){next(error);}
});
router.post('/',gate,...account,writeLimiter,async(req,res,next)=>{
  try {
    const data=await reserveBooking(req.auth,req.body);
    res.status(data.replayed?200:201).json({success:true,data});
  } catch(error) {
    // Only an occupied slot has this outcome. Other conflicts may need a same-key retry.
    if(error?.status===409 && error.code==='SLOT_UNAVAILABLE')
      return res.status(409).json({success:false,code:'SLOT_UNAVAILABLE',message:'Time no longer available'});
    next(error);
  }
});
const locationLimiter=rateLimit({windowMs:15*60*1000,limit:20,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>String(req.auth.userId)});
router.get('/:id/location',gate,...account,locationLimiter,async(req,res,next)=>{
  try {res.json({success:true,data:await discloseBookingLocation(req.auth,req.params.id)});}catch(error){next(error);}
});
router.get('/:id',gate,...account,chargerReadLimiter,async(req,res,next)=>{
  try {
    if(!/^[a-f0-9]{24}$/i.test(req.params.id))return res.status(400).json({success:false,message:'Invalid booking ID'});
    const host=req.user.role==='verified_host'?await Host.findOne({userId:req.user._id,status:'approved'}).select('_id').lean():null;
    const access=[{driverId:req.user._id}];if(host)access.push({hostId:host._id});
    const booking=await Booking.findOne({_id:req.params.id,$or:access}).select('chargerId vehicleId status connector startsAt endsAt responseDeadline revision powerKW pricePerKWhPaise currency').lean();
    if(!booking)return res.status(404).json({success:false,message:'Booking not found'});
    res.json({success:true,data:publicBooking(booking)});
  }catch(error){next(error);}
});
for(const action of ['accept','reject','cancel']){
  router.patch('/:id/'+action,gate,...account,writeLimiter,async(req,res,next)=>{
    try {const data=await changeBookingLifecycle(req.auth,req.params.id,actionBody(action,req.body));res.json({success:true,data});}catch(error){next(error);}
  });
}
mountBookingContact(router,gate,account);
export default router;
