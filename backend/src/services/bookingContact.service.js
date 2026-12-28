import mongoose from 'mongoose';
import Booking from '../models/booking.model.js';
import ChargingSession from '../models/chargingSession.model.js';
import AuthSession from '../models/authSession.model.js';
import Host from '../models/host.model.js';
import Charger from '../models/charger.model.js';
import User from '../models/user.model.js';
import {checkTab,contactPolicy,fail,limit,nextContact,quickMessages,validateCommand} from '../utils/bookingPrivacy.js';
import {bookingVoice as relay} from '../utils/bookingVoice.js';

let cleanup;
const select = (model,id,fields,tx) => model.findById(id).select(fields).session(tx).lean();
const lock = async (model,filter,tx) => {
  const result = await model.updateOne(filter,{$inc:{__v:1}},{session:tx,timestamps:false});
  if (result.modifiedCount!==1) fail(409);
};
async function snapshot(auth,id,tab,body,callId) {
  if (auth?.scope!=='account' || !mongoose.isObjectIdOrHexString(auth.userId) ||
      !mongoose.isObjectIdOrHexString(auth.sessionId)) fail(401);
  if (typeof id!=='string' || !/^[a-f0-9]{24}$/.test(id)) fail(400);
  checkTab(tab);
  return mongoose.connection.transaction(async tx=>{
    const userId=auth.userId;
    const booking=await select(Booking,id,'driverId hostId chargerId vehicleId status startsAt endsAt revision safetyCancelledBy',tx);
    if (!booking) fail();
    const host=await select(Host,booking.hostId,'userId status',tx);
    if (!host || ![String(booking.driverId),String(host.userId)].includes(String(userId))) fail();
    const keys='role accountStatus emailVerifiedAt';
    const driver=await select(User,booking.driverId,keys,tx);
    const owner=await select(User,host.userId,keys,tx);
    const charger=await select(Charger,booking.chargerId,'hostId status archivedAt availabilityStatus confirmsSafeAccess',tx);
    const q=ChargingSession.findOne({bookingId:id});
    if (booking.status==='completed') q.select('+privateContact');
    const charging=await q.session(tx).lean();
    const authFilter={_id:auth.sessionId,userId,revokedAt:null,expiresAt:{$gt:new Date()}};
    if (!await AuthSession.exists(authFilter).session(tx)) fail(401);
    if (callId!==undefined) {
      const peer=relay.peer(id,callId,userId);
      if (!await AuthSession.exists({_id:peer.session,userId:peer.user,revokedAt:null,expiresAt:{$gt:new Date()}}).session(tx)) {
        relay.closeIfCurrent(id,callId);
        fail(403);
      }
    }
    const context={booking,charging,host,owner,driver,charger,userId,now:new Date()};
    let p=contactPolicy(context);
    if (body && ['send','confirmEnd'].includes(body.action)) {
      const next=nextContact(context,body);
      // Serialize with cancellation, account revocation and concurrent acknowledgements.
      await lock(AuthSession,authFilter,tx);
      for (const account of [driver,owner]) await lock(User,{_id:account._id,accountStatus:'active'},tx);
      await lock(Host,{_id:host._id,status:'approved',userId:owner._id},tx);
      await lock(Charger,{_id:charger._id,status:'approved',archivedAt:null},tx);
      await lock(Booking,{_id:id,revision:booking.revision,status:'completed'},tx);
      const updated=await ChargingSession.updateOne({
        _id:charging._id,bookingId:id,status:'completed',revision:charging.revision,finalReadingId:charging.finalReadingId
      },{$set:{privateContact:next}},{session:tx,runValidators:true,timestamps:false});
      if (updated.modifiedCount!==1) fail(409);
      p=contactPolicy({...context,charging:{...charging,privateContact:next}});
    }
    const seat={id,recipient:String(p.role==='driver'?owner._id:driver._id),role:p.role,voice:p.voice,tab,user:String(userId),session:String(auth.sessionId),
      binding:[driver._id,owner._id,host._id,charger._id].join('/')};
    return {seat,p};
  },{readConcern:{level:'snapshot'}});
}
// The account inbox never lists bookings. Recheck the invitation against
// current participants, booking state and the caller's unrevoked session.
async function validCaller(invite) {
  const ok=await AuthSession.exists({_id:invite.session,userId:invite.caller,revokedAt:null,
    expiresAt:{$gt:new Date()}}).session(null);
  if(!ok)relay.closeIfCurrent(invite.id,invite.callId);
  return Boolean(ok);
}
export async function incomingCall(auth,tab) {
  if(auth?.scope!=='account'||!mongoose.isObjectIdOrHexString(auth.userId)||
     !mongoose.isObjectIdOrHexString(auth.sessionId))fail(401);
  checkTab(tab);
  const invite=relay.incoming(String(auth.userId));
  if(!invite||!await validCaller(invite))return {invite:null};
  const {seat,p}=await snapshot(auth,invite.id,tab,null);
  const call=relay.handle(seat);
  if(call.state!=='incoming'||call.id!==invite.callId)return {invite:null};
  return {invite:{bookingId:invite.id,role:p.role,callId:call.id,
    remainingMs:Math.max(0,invite.until-Date.now())}};
}
export async function contactRequest(auth,id,tab,body=null) {
  if (body!==null) validateCommand(body);
  const {seat,p}=await snapshot(auth,id,tab,body);
  const voiceCommand=body && !['send','confirmEnd'].includes(body.action);
  if(body?.action==='accept'){
    const invite=relay.incoming(String(auth.userId));
    if(!invite||invite.id!==id||invite.callId!==body.callId||!await validCaller(invite))fail(409);
  }
  const call=relay.handle(seat,voiceCommand?body:null);
  if (call.state==='outgoing' && !cleanup) {
    cleanup=setInterval(relay.sweep,1000);
    cleanup.unref();
  }
  return {role:p.role,call,complete:p.complete,sessionId:p.sessionId,confirmed:p.confirmed,
    chat:p.chat,messages:p.messages,choices:p.chat && p.messages.length<limit?quickMessages:{}};
}
export async function contactAudio(auth,id,tab,callId,bytes) {
  checkTab(callId);
  const {seat}=await snapshot(auth,id,tab,null,callId);
  return relay.exchange(seat,callId,bytes);
}
