import mongoose from 'mongoose';
import Notification from '../models/notification.model.js';
import NotificationOutbox from '../models/notificationOutbox.model.js';
import NotificationPreference from '../models/notificationPreference.model.js';
import User from '../models/user.model.js';
import Host from '../models/host.model.js';
import Booking from '../models/booking.model.js';
import {allowsBookingNotification,failurePlan,MAX_DELIVERY_ATTEMPTS} from '../utils/notificationDelivery.js';
import {bookingApiEnabled} from '../utils/bookingApi.js';
const due=now=>({state:'pending',$or:[{nextAttemptAt:null},{nextAttemptAt:{$lte:now}}]});
// Each event and all its recipient deliveries commit together. A concurrent worker
// must win the same outbox write before it can create notifications.
export async function processBookingNotifications(limit=50){
  if(!bookingApiEnabled(process.env,mongoose.connection.name))throw new Error('Notification delivery disabled');
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new TypeError('Invalid delivery batch size');
  const candidates=await NotificationOutbox.find(due(new Date())).sort({createdAt:1,_id:1}).limit(limit).lean();
  let processed=0,failed=0;
  for(const candidate of candidates){
    const attempts=candidate.attempts??0;
    const attemptFilter=attempts===0?{$or:[{attempts:0},{attempts:{$exists:false}}]}:{attempts};
    const filter={_id:candidate._id,$and:[due(new Date()),attemptFilter]};
    try{
      const changed=await mongoose.connection.transaction(async session=>{
        const event=await NotificationOutbox.findOneAndUpdate(filter,{$set:{state:'processed',processedAt:new Date(),nextAttemptAt:null}},{session,returnDocument:'after',runValidators:true}).lean();
        if(!event)return false;
        const booking=await Booking.findById(event.bookingId).select('driverId hostId revision').session(session).lean();
        if(!booking||String(booking.driverId)!==String(event.driverId)||String(booking.hostId)!==String(event.hostId)||booking.revision<event.revision)throw new Error('Invalid event references');
        const host=await Host.findById(event.hostId).select('userId status').session(session).lean();
        const recipients=[{id:event.driverId,audience:'driver'},...(host?.status==='approved'?[{id:host.userId,audience:'host'}]:[])];
        const seen=new Set();
        for(const {id,audience} of recipients){
          if(!id||seen.has(String(id)))continue;seen.add(String(id));
          const user=await User.findById(id).select('accountStatus emailVerifiedAt role').session(session).lean();
          if(audience==='host'&&user?.role!=='verified_host')continue;
          const preference=await NotificationPreference.findOne({userId:id}).session(session).lean();
          if(!allowsBookingNotification(user,preference))continue;
          await Notification.updateOne({recipientId:id,eventId:event._id},{$setOnInsert:{bookingId:event.bookingId,bookingStatus:event.bookingStatus,audience,readAt:null}},{session,upsert:true,runValidators:true,setDefaultsOnInsert:true});
        }
        return true;
      });
      if(changed)processed++;
    }catch{
      // A failed transaction leaves no delivered rows. Do not overwrite a competing success.
      const plan=attempts>=MAX_DELIVERY_ATTEMPTS?{state:'dead_letter',nextAttemptAt:null}:failurePlan(attempts,new Date());
      try{const result=await NotificationOutbox.updateOne(filter,{$set:plan},{runValidators:true});if(result.modifiedCount)failed++;}catch{failed++;}
    }
  }
  return {processed,failed};
}
