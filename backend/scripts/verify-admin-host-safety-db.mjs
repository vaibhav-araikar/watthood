import NotificationOutbox from '../src/models/notificationOutbox.model.js';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import mongoose from 'mongoose';
import express from 'express';
import sharp from 'sharp';
import Admin from '../src/models/admin.model.js';
import AdminSession from '../src/models/adminSession.model.js';
import AdminAuditLog from '../src/models/adminAuditLog.model.js';
import User from '../src/models/user.model.js';
import AuthSession from '../src/models/authSession.model.js';
import OtpChallenge from '../src/models/otpChallenge.model.js';
import HostOtpChallenge from '../src/models/hostOtpChallenge.model.js';
import PasswordReset from '../src/models/passwordReset.model.js';
import EmailChangeChallenge from '../src/models/emailChangeChallenge.model.js';
import Host from '../src/models/host.model.js';
import Charger from '../src/models/charger.model.js';
import Booking from '../src/models/booking.model.js';
import BookingSlot from '../src/models/bookingSlot.model.js';
import {EVIDENCE_TYPES} from '../src/models/chargerEvidence.schema.js';
import {newAdminToken,hashAdminToken} from '../src/utils/adminSecurity.js';
import {reviewChecks} from '../src/utils/adminChargerReview.js';
import routes from '../src/routes/adminOperations.routes.js';
assert.equal(process.env.NODE_ENV,'development');
assert.ok(process.env.WATTHOOD_TEST_MONGO_URI,'Dedicated test URI required');
const dbName='wh_test_safety_'+randomUUID().replaceAll('-','').slice(0,16);
const oid=()=>new mongoose.Types.ObjectId();
let server,connected=false;
try {
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{dbName,serverSelectionTimeoutMS:10000});
  assert.equal(mongoose.connection.name,dbName);connected=true;
  process.env.ADMIN_AUTH_ENABLED='true';process.env.ADMIN_ORIGIN='http://localhost:5174';
  for(const model of [NotificationOutbox,Admin,AdminSession,AdminAuditLog,User,Host,Charger,AuthSession,OtpChallenge,HostOtpChallenge,PasswordReset,EmailChangeChallenge,Booking,BookingSlot])await model.createIndexes();
  const now=new Date(),expiresAt=new Date(Date.now()+600000),userId=oid();
  const address={addressLine1:'Synthetic test address',city:'Nagpur',state:'Maharashtra',postalCode:'440001',country:'India'};
  await User.collection.insertOne({_id:userId,name:'Synthetic reviewer fixture',email:'charger-owner@example.test',phone:'9000000001',passwordHash:'synthetic',role:'verified_host',accountStatus:'active',emailVerifiedAt:now,createdAt:now,updatedAt:now});
  const host=await Host.create({userId,displayName:'Synthetic test host',propertyType:'independent_house',propertyAuthorization:'owner',address,declarations:{hasPropertyPermission:true,acceptsSafetyRequirements:true,confirmsInformationAccuracy:true},status:'approved'});
  const image=await sharp({create:{width:100,height:100,channels:3,background:'#38e88a'}}).webp().toBuffer();
  const verificationEvidence=Object.fromEntries(EVIDENCE_TYPES.map(type=>[type,{image,contentType:'image/webp',uploadedAt:now}]));
  const complete={hostId:host._id,name:'Synthetic charger',chargingType:'ac',connectorTypes:['type2'],powerKW:7.4,pricePerKWhPaise:850,address,location:{type:'Point',coordinates:[79.0882,21.1458]},locationSource:'test_fixture',locationConfirmedAt:now,configuration:{equipment:{manufacturer:'Test maker',model:'Test model'},metering:{type:'integrated'},safety:{acceptsElectricalSafetyRequirements:true,confirmsEquipmentCondition:true,agreesToProvideEvidence:true},timeZone:'Asia/Kolkata',operatingHours:[{day:1,opensAt:'08:00',closesAt:'20:00'}]},verificationEvidence,confirmsSafeAccess:true,status:'pending_review',submittedAt:now};
  const good=await Charger.create(complete),bad=await Charger.create({...complete,name:'Incomplete charger',verificationEvidence:undefined}),draft=await Charger.create({...complete,name:'Draft charger',status:'draft',submittedAt:null}),archived=await Charger.create({...complete,name:'Archived charger',archivedAt:now});
  const tokens={};
  for(const role of ['super_admin','support_admin','operations_admin','analyst']){
    const adminId=oid(),token=newAdminToken();tokens[role]=token;
    await Admin.collection.insertOne({_id:adminId,name:role,email:role+'@example.test',role,status:'active'});
    await AdminSession.collection.insertOne({_id:oid(),adminId,tokenHash:hashAdminToken(token),revokedAt:null,expiresAt});
  }
  const app=express();app.use(express.json());app.use('/api/v1/admin/operations',routes);app.use((err,req,res,next)=>{console.error('Test service error:',err.name,err.message);res.status(500).json({success:false,message:'Test service error'});});
  server=await new Promise((resolve,reject)=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.on('error',reject);});
  const base=`http://127.0.0.1:${server.address().port}/api/v1/admin/operations/`;
  async function call(path,{method='GET',token=tokens.super_admin,body,revision,origin=process.env.ADMIN_ORIGIN,expected=200}={}){
    const r=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token}`,Origin:origin,...(body?{'Content-Type':'application/json'}:{}),...(revision?{'X-Charger-Updated-At':revision}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});
    assert.equal(r.status,expected,`${method} ${path}: ${r.status===expected?'':await r.clone().text()}`);return r;
  }
  const path=id=>`chargers/${id}/review`;
  const body=(doc,action='approve')=>({action,reason:'Synthetic test review reason',expectedUpdatedAt:doc.updatedAt.toISOString(),...(action==='approve'?{verification:{method:'site_inspection',reference:'Synthetic inspection fixture ONLY',checks:Object.fromEntries(reviewChecks.map(k=>[k,true]))}}:{})});
  const patch=(doc,action,expected,extra={})=>call(path(doc._id),{method:'PATCH',body:body(doc,action),expected,...extra});
  await call(path(good._id),{token:'ordinary.jwt',expected:401});await call(path(good._id),{token:tokens.support_admin,expected:403});await call(path(good._id),{token:tokens.analyst,expected:403});await call(path(archived._id),{expected:404});
  const details=(await (await call(path(good._id))).json()).data;
  assert.equal(details.readiness.ready,true);assert.equal(details.evidence.length,5);assert.equal(details.charger.verificationEvidence,undefined);
  const list=(await (await call('chargers')).json()).data;assert.ok(list.rows.every(r=>!r.verificationEvidence&&!r.location));
  await patch(good,'approve',403,{origin:'http://untrusted.test'});await patch(draft,'approve',409);await patch(bad,'approve',409);
  await patch(good,'approve',409); // All evidence must be retrieved by this reviewer for this revision.
  const photoPath=path(good._id)+'/evidence/';
  await call(photoPath+'charger',{token:tokens.support_admin,revision:good.updatedAt.toISOString(),expected:403});
  await call(photoPath+'charger',{revision:'2000-01-01T00:00:00.000Z',expected:409});
  await call(photoPath+'invalid',{revision:good.updatedAt.toISOString(),expected:400});
  for(const type of EVIDENCE_TYPES){const r=await call(photoPath+type,{revision:good.updatedAt.toISOString()});assert.equal(r.headers.get('content-type'),'image/webp');assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(Buffer.from(await r.arrayBuffer()),image);}
  assert.equal(await AdminAuditLog.countDocuments({action:'charger.evidence_view',targetId:good._id}),5);
  await patch(good,'approve',409,{token:tokens.operations_admin}); // Evidence retrieval is session-specific.
  await User.updateOne({_id:userId},{$set:{accountStatus:'suspended'}});await patch(good,'approve',409);await User.updateOne({_id:userId},{$set:{accountStatus:'active'}});
  // A valid approval and a duplicate racing request must result in exactly one approval.
  const send=()=>fetch(base+path(good._id),{method:'PATCH',headers:{Authorization:`Bearer ${tokens.super_admin}`,Origin:process.env.ADMIN_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(body(good)),signal:AbortSignal.timeout(20000)});
  const results=await Promise.all([send(),send()]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const approved=await Charger.findById(good._id).lean();assert.equal(approved.status,'approved');assert.equal(approved.locationVerified,true);assert.ok(approved.locationVerifiedAt);assert.equal(approved.availabilityStatus,'offline');assert.equal(approved.acceptInstantBookings,false);assert.equal(approved.acceptScheduledBookings,false);
  assert.equal(await AdminAuditLog.countDocuments({action:'charger.approve',targetId:good._id}),1);
  await patch(bad,'reject',200);const rejected=await Charger.findById(bad._id).lean();assert.equal(rejected.status,'rejected');assert.equal(rejected.locationVerified,false);assert.equal(rejected.reviewNotes,'Synthetic test review reason');await patch(rejected,'return_to_draft',200);
  const returned=await Charger.findById(bad._id).lean();assert.equal(returned.status,'draft');assert.equal(returned.submittedAt,null);assert.equal(returned.availabilityStatus,'offline');
  const audit=(await(await call('audit?status=charger.approve')).json()).data.rows[0];assert.equal(audit.verificationMethod,'site_inspection');assert.equal(audit.targetType,'charger');
  console.log('PASS: Authorization, privacy, stale revision, readiness, session-bound evidence and active host checks');
  console.log('PASS: Concurrent approval, offline defaults, rejection, correction and audit history');
  // Verify the new safety controls in the same isolated database.
  const getUser=()=>User.findById(userId).lean();
  const hostBody=(user,status='suspended')=>({status,reason:'Synthetic host safety review',expectedUpdatedAt:user.updatedAt.toISOString()});
  const hostPath=`users/${userId}/host-status`;
  const hostPatch=(user,status,expected,extra={})=>call(hostPath,{method:'PATCH',body:hostBody(user,status),expected,...extra});
  let owner=await getUser();
  await hostPatch(owner,'suspended',403,{token:tokens.operations_admin});
  await hostPatch(owner,'suspended',403,{origin:'http://untrusted.test'});
  await Charger.updateOne({_id:good._id},{$set:{availabilityStatus:'occupied'}});
  let occupied=await Charger.findById(good._id).lean();
  await patch(occupied,'suspend',409);
  await hostPatch(owner,'suspended',409);
  assert.equal((await getUser()).accountStatus,'active');
  assert.equal((await Charger.findById(good._id).lean()).availabilityStatus,'occupied');
  await Charger.updateOne({_id:good._id},{$set:{availabilityStatus:'available'}});
  const available=await Charger.findById(good._id).lean();
  const extraCharger=await Charger.create({...complete,status:'approved',locationVerified:true,locationVerifiedAt:new Date(),availabilityStatus:'maintenance'});
  const activeSession=oid();
  await AuthSession.collection.insertOne({_id:activeSession,userId,refreshTokenHash:'synthetic-host-session',revokedAt:null,expiresAt});
  for(const model of [OtpChallenge,HostOtpChallenge,PasswordReset,EmailChangeChallenge])await model.collection.insertOne({_id:oid(),userId,consumedAt:null,expiresAt});
  // Seed synthetic reservations without enabling public booking routes.
  async function seedBooking(chargerId,status='requested') {
    const startsAt=new Date(Math.ceil((Date.now()+3600000)/1800000)*1800000);
    const booking=await Booking.create({driverId:oid(),hostId:host._id,chargerId,vehicleId:oid(),idempotencyKey:randomUUID(),connector:'type2',startsAt,endsAt:new Date(+startsAt+1800000),responseDeadline:new Date(Date.now()+600000),status,powerKW:7.4,pricePerKWhPaise:850});
    await BookingSlot.create({bookingId:booking._id,chargerId,startsAt});
    return booking;
  }
  const pendingBooking=await seedBooking(good._id);
  const confirmedBooking=await seedBooking(extraCharger._id,'confirmed');
  // A corrupt reservation must roll back the whole suspension, not just the slot release.
  await BookingSlot.deleteMany({bookingId:pendingBooking._id});
  await hostPatch(owner,'suspended',409);
  assert.equal((await getUser()).accountStatus,'active');
  assert.equal((await Booking.findById(confirmedBooking._id)).status,'confirmed');
  assert.equal(await NotificationOutbox.countDocuments({bookingId:{$in:[pendingBooking._id,confirmedBooking._id]}}),0);
  await BookingSlot.create({bookingId:pendingBooking._id,chargerId:good._id,startsAt:pendingBooking.startsAt});
  // Exactly one concurrent suspension can succeed.
  const sendHost=()=>fetch(base+hostPath,{method:'PATCH',headers:{Authorization:`Bearer ${tokens.super_admin}`,Origin:process.env.ADMIN_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(hostBody(owner)),signal:AbortSignal.timeout(20000)});
  const hostResults=await Promise.all([sendHost(),sendHost()]);assert.deepEqual(hostResults.map(r=>r.status).sort(),[200,409]);
  assert.equal((await getUser()).accountStatus,'suspended');
  for(const booking of [pendingBooking,confirmedBooking]){const saved=await Booking.findById(booking._id);assert.equal(saved.status,'cancelled');assert.equal(saved.revision,1);assert.ok(saved.safetyCancelledBy);assert.equal(await BookingSlot.countDocuments({bookingId:booking._id}),0);}
  for(const id of [good._id,extraCharger._id]){const c=await Charger.findById(id).lean();assert.equal(c.status,'suspended');assert.equal(c.availabilityStatus,'offline');assert.equal(c.locationVerified,false);assert.equal(c.acceptInstantBookings,false);assert.equal(c.acceptScheduledBookings,false);}
  assert.equal((await Charger.findById(draft._id).lean()).status,'draft');
  assert.equal((await Charger.findById(archived._id).lean()).status,'pending_review');
  assert.ok((await AuthSession.findById(activeSession).lean()).revokedAt);
  for(const model of [OtpChallenge,HostOtpChallenge,PasswordReset,EmailChangeChallenge])assert.ok((await model.findOne({userId}).lean()).consumedAt);
  assert.equal(await AdminAuditLog.countDocuments({action:'host.suspend',targetId:userId}),1);
  assert.equal(await AdminAuditLog.countDocuments({action:'charger.suspend',targetId:{$in:[good._id,extraCharger._id]}}),2);
  let suspended=await Charger.findById(good._id).lean();await patch(suspended,'reopen',409);
  owner=await getUser();await hostPatch(owner,'active',200);
  assert.equal((await getUser()).accountStatus,'active');assert.ok((await AuthSession.findById(activeSession).lean()).revokedAt);
  assert.equal((await Charger.findById(good._id).lean()).status,'suspended');
  await patch(available,'suspend',409);await patch(suspended,'reopen',200);
  const reopened=await Charger.findById(good._id).lean();assert.equal(reopened.status,'draft');assert.equal(reopened.submittedAt,null);assert.equal(reopened.locationVerified,false);
  // Independently suspend another approved, unoccupied charger.
  const independent=await Charger.create({...complete,status:'approved',locationVerified:true,locationVerifiedAt:new Date(),availabilityStatus:'available'});
  const independentBooking=await seedBooking(independent._id,'confirmed');
  await patch(independent,'suspend',200,{token:tokens.operations_admin});
  assert.equal((await Booking.findById(independentBooking._id)).status,'cancelled');
  assert.equal(await BookingSlot.countDocuments({bookingId:independentBooking._id}),0);
  for(const booking of [pendingBooking,confirmedBooking,independentBooking]){const events=await NotificationOutbox.find({bookingId:booking._id}).lean();assert.equal(events.length,1);assert.equal(events[0].bookingStatus,'cancelled');assert.equal(events[0].revision,1);}
  console.log('PASS: Suspension notification events and rollback');
  console.log('PASS: Booking cancellation, rollback and atomic slot release during host and charger suspension');
  const blocked=await Charger.findById(independent._id).lean();assert.equal(blocked.status,'suspended');assert.equal(blocked.availabilityStatus,'offline');
  assert.equal(await AdminAuditLog.countDocuments({action:'charger.reopen',targetId:good._id}),1);
  assert.equal(await AdminAuditLog.countDocuments({action:'host.reactivate',targetId:userId}),1);
  console.log('PASS: Host suspension cascade, occupied protection, audit, session revocation, reactivation and independent charger safety');
  console.log('ALL HOST SAFETY DATABASE CHECKS PASSED');
} finally {
  try{if(server)await new Promise(resolve=>server.close(resolve));if(connected&&mongoose.connection.name===dbName&&dbName.startsWith('wh_test_safety_')){await mongoose.connection.dropDatabase();console.log('PASS: Temporary host safety database removed');}}
  finally{await mongoose.disconnect();}
}
