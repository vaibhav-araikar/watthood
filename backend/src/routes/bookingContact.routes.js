import express from 'express';
import {requireTrustedOrigin} from '../middleware/csrf.middleware.js';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import {contactRequest,contactAudio,incomingCall} from '../services/bookingContact.service.js';
import {frameBytes,fail,localContactEnabled} from '../utils/bookingPrivacy.js';

export function mountBookingContact(router,gate,account) {
  const base='/:id/contact';
  const guard=(req,res,next)=>{
    if (!localContactEnabled(process.env,mongoose.connection.name,req.socket.remoteAddress))
      return res.status(404).json({success:false,message:'Route not found'});
    if (Object.keys(req.query).length) return next(Object.assign(new Error(),{status:400}));
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    next();
  };
  const perMinute=limit=>rateLimit({windowMs:60000,limit,standardHeaders:true,legacyHeaders:false,
    keyGenerator:req=>String(req.auth.userId)});
  const guards=[gate,guard,...account];
  const tab=req=>req.get('X-WattHood-Tab');
  router.get(base,...guards,perMinute(90),async(req,res)=>{
    const data=await contactRequest(req.auth,req.params.id,tab(req));
    res.json({success:true,data});
  });
  router.post(base,...guards,requireTrustedOrigin,perMinute(24),async(req,res)=>{
    if (!req.is('application/json') || !req.body) fail(400);
    const data=await contactRequest(req.auth,req.params.id,tab(req),req.body);
    res.json({success:true,data});
  });
  router.post(base+'/audio',...guards,requireTrustedOrigin,perMinute(210),
    express.raw({type:'application/octet-stream',limit:frameBytes,inflate:false}),async(req,res)=>{
      if (!req.is('application/octet-stream') || !Buffer.isBuffer(req.body) || req.body.length!==frameBytes) fail(400);
      try {
        const frame=await contactAudio(req.auth,req.params.id,tab(req),req.get('X-WattHood-Call'),req.body);
        if (!frame) return res.status(204).end();
        res.type('application/octet-stream').end(frame);
      } finally { req.body.fill(0); }
    });
  router.get('/calls/incoming',...guards,perMinute(90),async(req,res)=>{
    const data=await incomingCall(req.auth,tab(req));
    res.json({success:true,data});
  });
}
