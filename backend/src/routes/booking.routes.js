import express from 'express';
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
    res.json({success:true,data:{slots,slotMinutes:30,estimatePerSlot:estimateElectricity(charger.powerKW,charger.pricePerKWhPaise,30),bookingEnabled:false,availabilityIsAdvisory:true}});
  }catch(error){next(error);}
});
export default router;
