import {getChargingRecovery} from '../services/chargingRecovery.service.js';
import express from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import {authenticate,requireVerifiedAccount,requireRoles} from '../middleware/auth.middleware.js';
import {requireTrustedOrigin} from '../middleware/csrf.middleware.js';
import {chargingApiEnabled,id,revision,exact,headerInteger,hex64,decision,publicSession} from '../utils/chargingApi.js';
import ChargingSession from '../models/chargingSession.model.js';
import Host from '../models/host.model.js';
import {checkInCharging} from '../services/chargingCheckIn.service.js';
import {issueAuthorization,verifyAuthorization} from '../services/chargingAuthorization.service.js';
import {submitInitialReading,getPendingInitialEvidence,verifyInitialReading} from '../services/chargingInitialMeter.service.js';
import {startCharging} from '../services/chargingStart.service.js';
import {submitIntermediateReading,getIntermediateEvidence,verifyIntermediateReading,getChargingProgress} from '../services/chargingProgress.service.js';
import {stopCharging,submitFinalReading,getFinalEvidence,verifyFinalReading} from '../services/chargingFinalMeter.service.js';
import {completeCharging} from '../services/chargingCompletion.service.js';
const router=express.Router();
const error=(status)=>Object.assign(new Error('Charging request rejected'),{status});
const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){next(e);}};
const send=(res,data)=>res.json({success:true,data});
const limiter=limit=>rateLimit({windowMs:15*60*1000,limit,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>String(req.auth.userId)});
const key=()=>Buffer.from(process.env.CHARGING_AUTH_TEST_KEY,'hex');
const write=limiter(60),read=limiter(120),secret=limiter(15),image=limiter(30);
router.use((req,res,next)=>{res.set('Cache-Control','no-store');if(!chargingApiEnabled(process.env,mongoose.connection.name))return next(error(404));next();});
router.use(authenticate,requireVerifiedAccount,requireRoles('driver','pending_host','verified_host'));
router.use((req,res,next)=>['GET','HEAD'].includes(req.method)?next():requireTrustedOrigin(req,res,next));
const root='/charging-sessions/:sessionId';
const sid=req=>id(req.params.sessionId);
const rev=req=>revision(exact(req.body,['revision']).revision);
router.post('/bookings/:bookingId/check-in',write,wrap(async(req,res)=>send(res,await checkInCharging(req.auth,id(req.params.bookingId),{revision:rev(req)}))));
router.get('/charging-sessions/by-booking/:bookingId',read,wrap(async(req,res)=>send(res,await getChargingRecovery(req.auth,id(req.params.bookingId)))));
router.get(root,read,wrap(async(req,res)=>{
 const host=req.user.role==='verified_host'?await Host.findOne({userId:req.auth.userId,status:'approved'}).select('_id').lean():null;
 const access=[{driverId:req.auth.userId}];if(host)access.push({hostId:host._id});
 const row=await ChargingSession.findOne({_id:sid(req),$or:access}).lean();if(!row)throw error(404);send(res,publicSession(row));
}));
router.post(root+'/authorization',secret,wrap(async(req,res)=>send(res,await issueAuthorization(req.auth,sid(req),rev(req),key()))));
router.post(root+'/authorization/verify',secret,wrap(async(req,res)=>{const b=exact(req.body,['revision','token']);send(res,await verifyAuthorization(req.auth,sid(req),revision(b.revision),hex64(b.token),key()));}));
for(const [path,service] of [['start',startCharging],['stop',stopCharging],['complete',completeCharging]])router.post(root+'/'+path,write,wrap(async(req,res)=>send(res,await service(req.auth,sid(req),rev(req)))));
router.get(root+'/progress',read,wrap(async(req,res)=>send(res,await getChargingProgress(req.auth,sid(req),headerInteger(req.get('X-Session-Revision'))))));
let activeImages=0;
// Hold the shared image budget through body parsing, sanitization and database operation.
const budget=fn=>wrap(async(req,res)=>{if(activeImages>=2)throw error(429);activeImages++;try{await fn(req,res);}finally{activeImages--;}});
const raw=express.raw({type:['image/jpeg','image/png'],limit:2*1024*1024,inflate:false});
const parse=(req,res)=>new Promise((resolve,reject)=>raw(req,res,e=>e?reject(e):resolve()));
for(const [kind,submit,get,verify] of [['initial',submitInitialReading,getPendingInitialEvidence,verifyInitialReading],['intermediate',submitIntermediateReading,getIntermediateEvidence,verifyIntermediateReading],['final',submitFinalReading,getFinalEvidence,verifyFinalReading]]){
 const path=root+'/readings/'+kind;
 router.post(path,image,requireRoles('verified_host'),budget(async(req,res)=>{
   const sessionId=sid(req),r=headerInteger(req.get('X-Session-Revision')),wh=headerInteger(req.get('X-Reading-Wh'));
   if(!req.is(['image/jpeg','image/png']))throw error(415);
   await parse(req,res);if(!Buffer.isBuffer(req.body)||!req.body.length)throw error(400);
   send(res,await submit(req.auth,sessionId,r,wh,req.body));
 }));
 router.get(path+'/:readingId/evidence',image,budget(async(req,res)=>{
   const data=await get(req.auth,sid(req),headerInteger(req.get('X-Session-Revision')),id(req.params.readingId));
   res.set({'X-Evidence-Digest':data.digest,'X-Reading-Wh':String(data.readingWh),'Content-Disposition':'attachment; filename="meter.png"','X-Content-Type-Options':'nosniff','Access-Control-Expose-Headers':'X-Evidence-Digest, X-Reading-Wh'});res.type('image/png').send(data.bytes);
 }));
 router.patch(path+'/:readingId/verify',image,budget(async(req,res)=>{const b=decision(req.body);send(res,await verify(req.auth,sid(req),b.revision,id(req.params.readingId),b.digest,b.accepted));}));
}
export default router;
