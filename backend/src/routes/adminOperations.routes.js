import express from 'express';
import rateLimit from 'express-rate-limit';
import { adminEnabled, authenticateAdmin, requireAdminPermission, requireAdminOrigin } from '../middleware/adminAuth.middleware.js';
import { directories, parseDirectoryQuery } from '../utils/adminDirectory.js';
import { getAdminOverview, listAdminDirectory } from '../services/adminOperations.service.js';

import { parseUserStatusChange } from '../utils/adminUserStatus.js';
import { changeUserStatus, AdminStatusError } from '../services/adminUserStatus.service.js';

import { parseChargerReview, validReviewId, parseReviewRevision } from '../utils/adminChargerReview.js';
import { getAdminChargerReview, getAdminReviewEvidence, reviewCharger, ChargerReviewError } from '../services/adminChargerReview.service.js';

const router = express.Router();
const ipLimiter = rateLimit({ windowMs: 60000, limit: 240, standardHeaders: true, legacyHeaders: false });
const adminLimiter = rateLimit({ windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false, keyGenerator: req => req.adminAuth.admin.id });
router.use((req,res,next) => {
  res.set('Cache-Control','no-store');
  if (!adminEnabled()) return res.status(404).json({success:false,message:'Not found'});
  next();
}, ipLimiter, authenticateAdmin, requireAdminPermission('admin:access'), adminLimiter);
router.get('/overview', requireAdminPermission('analytics:read'), async (req,res,next) => {
  try { res.json({success:true,data:await getAdminOverview()}); } catch (error) { next(error); }
});
for (const [kind,config] of Object.entries(directories)) {
  router.get(`/${kind}`, requireAdminPermission(config.permission), async (req,res,next) => {
    try {
      const options = parseDirectoryQuery(kind,req.query);
      if (!options) return res.status(400).json({success:false,message:'Invalid search or pagination filters'});
      res.json({success:true,data:await listAdminDirectory(kind,options)});
    } catch (error) { next(error); }
  });
}
const statusLimiter=rateLimit({windowMs:15*60*1000,limit:15,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>req.adminAuth.admin.id});
router.patch('/users/:id/status',requireAdminOrigin,requireAdminPermission('users:manage'),statusLimiter,async(req,res,next)=>{
  try {
    const change=parseUserStatusChange(req.params.id,req.body);
    if (!change) return res.status(400).json({success:false,message:'Valid status, revision and audit reason required'});
    res.json({success:true,data:await changeUserStatus(req.adminAuth,change)});
  } catch(error) {
    if(error instanceof AdminStatusError) return res.status(error.status).json({success:false,message:error.message});
    next(error);
  }
});
// Host account status changes share the existing account mutation limiter.
router.patch('/users/:id/host-status',requireAdminOrigin,requireAdminPermission('users:manage'),statusLimiter,async(req,res,next)=>{
  try {
    const change=parseUserStatusChange(req.params.id,req.body);
    if(!change)return res.status(400).json({success:false,message:'Valid status, revision and audit reason required'});
    res.json({success:true,data:await changeUserStatus(req.adminAuth,change,{hostMode:true})});
  }catch(error){
    if(error instanceof AdminStatusError)return res.status(error.status).json({success:false,message:error.message});
    next(error);
  }
});
// Private review routes require the stronger charger-review permission.
const reviewLimiter=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>req.adminAuth.admin.id});
function reviewError(error,res,next) {
  if(error instanceof ChargerReviewError)return res.status(error.status).json({success:false,message:error.message});
  next(error);
}
router.get('/chargers/:id/review',requireAdminPermission('chargers:review'),async(req,res,next)=>{
  try {
    if(!validReviewId(req.params.id))return res.status(400).json({success:false,message:'Invalid charger ID'});
    res.json({success:true,data:await getAdminChargerReview(req.params.id)});
  } catch(error){reviewError(error,res,next);}
});
router.get('/chargers/:id/review/evidence/:type',requireAdminPermission('chargers:review'),async(req,res,next)=>{
  try {
    const revision=parseReviewRevision(req.get('X-Charger-Updated-At'));
    if(!validReviewId(req.params.id)||!revision)return res.status(400).json({success:false,message:'Valid charger ID and revision required'});
    const image=await getAdminReviewEvidence(req.adminAuth,req.params.id,req.params.type,revision);
    res.set('X-Content-Type-Options','nosniff').set('Cache-Control','no-store').type('image/webp').send(image);
  }catch(error){reviewError(error,res,next);}
});
router.patch('/chargers/:id/review',requireAdminOrigin,requireAdminPermission('chargers:review'),reviewLimiter,async(req,res,next)=>{
  try {
    const change=parseChargerReview(req.params.id,req.body);
    if(!change)return res.status(400).json({success:false,message:'Valid review action, reason, revision and independent verification required'});
    res.json({success:true,data:await reviewCharger(req.adminAuth,change)});
  }catch(error){reviewError(error,res,next);}
});
export default router;
