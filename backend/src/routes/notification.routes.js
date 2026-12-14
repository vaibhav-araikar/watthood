import express from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import Notification from '../models/notification.model.js';
import {authenticate,requireVerifiedAccount} from '../middleware/auth.middleware.js';
import {bookingApiEnabled} from '../utils/bookingApi.js';
import {parseNotificationQuery,notificationFilter,notificationCursor,publicNotification} from '../utils/notificationDelivery.js';
const router=express.Router();
router.use((req,res,next)=>{res.set('Cache-Control','no-store');next();});
router.use((req,res,next)=>bookingApiEnabled(process.env,mongoose.connection.name)?next():res.status(404).json({success:false,message:'Route not found'}));
router.use(authenticate,requireVerifiedAccount,rateLimit({windowMs:15*60*1000,limit:120,standardHeaders:true,legacyHeaders:false,keyGenerator:req=>String(req.auth.userId)}));
router.get('/',async(req,res,next)=>{
  try{const query=parseNotificationQuery(req.query);const rows=await Notification.find(notificationFilter(query,req.user._id)).sort({createdAt:-1,_id:-1}).limit(query.limit+1).lean();const page=rows.slice(0,query.limit);res.json({success:true,data:{notifications:page.map(publicNotification),nextCursor:rows.length>query.limit?notificationCursor(page.at(-1)):null}});}catch(error){next(error);}
});
router.get('/unread-count',async(req,res,next)=>{
  try{res.json({success:true,data:{count:await Notification.countDocuments({recipientId:req.user._id,readAt:null})}});}catch(error){next(error);}
});
const emptyBody=(req,res,next)=>req.body&&Object.keys(req.body).length?res.status(400).json({success:false,message:'Invalid request'}):next();
router.patch('/read-all',emptyBody,async(req,res,next)=>{
  try{const result=await Notification.updateMany({recipientId:req.user._id,readAt:null},{$set:{readAt:new Date()}});res.json({success:true,data:{updated:result.modifiedCount}});}catch(error){next(error);}
});
router.patch('/:id/read',emptyBody,async(req,res,next)=>{
  try{if(!/^[a-f0-9]{24}$/i.test(req.params.id))return res.status(400).json({success:false,message:'Invalid notification ID'});const filter={_id:req.params.id,recipientId:req.user._id};const row=await Notification.findOneAndUpdate({...filter,readAt:null},{$set:{readAt:new Date()}},{returnDocument:'after'}).lean()??await Notification.findOne(filter).lean();if(!row)return res.status(404).json({success:false,message:'Notification not found'});res.json({success:true,data:publicNotification(row)});}catch(error){next(error);}
});
export default router;
