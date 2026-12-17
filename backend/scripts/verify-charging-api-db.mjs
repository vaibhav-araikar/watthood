import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import mongoose from 'mongoose';
import sharp from 'sharp';
import BookingSlot from '../src/models/bookingSlot.model.js';
import {bookingSlots,SLOT_MS} from '../src/utils/booking.js';
import Booking from '../src/models/booking.model.js';
import User from '../src/models/user.model.js';
import Host from '../src/models/host.model.js';
import Charger from '../src/models/charger.model.js';
import Vehicle from '../src/models/vehicle.model.js';
import AuthSession from '../src/models/authSession.model.js';
import ChargingSession from '../src/models/chargingSession.model.js';
import ChargingAuthorization from '../src/models/chargingAuthorization.model.js';
import MeterReading from '../src/models/meterReading.model.js';
import MeterEvidence from '../src/models/meterEvidence.model.js';
assert.equal(process.env.NODE_ENV,'development');
assert.ok(process.env.WATTHOOD_TEST_MONGO_URI,'Dedicated test URI required');
process.env.JWT_ACCESS_SECRET=randomBytes(32).toString('hex');
process.env.CHARGING_AUTH_TEST_KEY=randomBytes(32).toString('hex');
process.env.BOOKING_API_TEST_ENABLED='true';
process.env.CORS_ORIGINS='http://127.0.0.1:5188';
delete process.env.CHARGING_API_TEST_ENABLED;
delete process.env.ADMIN_AUTH_ENABLED;
const dbName='wh_test_charge_'+randomUUID().replaceAll('-','').slice(0,16);
assert.ok(Buffer.byteLength(dbName)<=38);
const oid=()=>new mongoose.Types.ObjectId();
const id=x=>String(x);
let connected=false, server;
try {
  await mongoose.connect(process.env.WATTHOOD_TEST_MONGO_URI,{dbName,serverSelectionTimeoutMS:10000});
  assert.equal(mongoose.connection.name,dbName);connected=true;
  for(const M of [User,Host,Charger,Vehicle,AuthSession,Booking,BookingSlot,ChargingSession,ChargingAuthorization,MeterReading,MeterEvidence]) await M.createIndexes();
  const now=new Date(), host=oid(), charger=oid();
  async function makeAccount(role,n){
    const userId=oid(),sessionId=oid();
    await User.collection.insertOne({_id:userId,role,accountStatus:'active',emailVerifiedAt:now,email:`charge${n}@example.test`,phone:`900000000${n}`,name:'Synthetic test user',passwordHash:'fixture',__v:0});
    await AuthSession.collection.insertOne({_id:sessionId,userId,revokedAt:null,expiresAt:new Date(+now+3600000),refreshTokenHash:`fixture${n}`,__v:0});
    return {userId:id(userId),sessionId:id(sessionId),scope:'account'};
  }
  const driver=await makeAccount('driver',1), owner=await makeAccount('verified_host',2), outsider=await makeAccount('driver',3);
  await Host.collection.insertOne({_id:host,userId:new mongoose.Types.ObjectId(owner.userId),status:'approved',__v:0});
  await Charger.collection.insertOne({_id:charger,hostId:host,status:'approved',archivedAt:null,availabilityStatus:'available',acceptScheduledBookings:true,locationVerified:true,locationVerifiedAt:now,locationConfirmedAt:now,confirmsSafeAccess:true,location:{type:'Point',coordinates:[79,21]},connectorTypes:['type2'],powerKW:7.4,pricePerKWhPaise:1000,__v:0});
  const vehicle=oid(),booking=oid();
  const start=new Date(Math.floor(+now/SLOT_MS)*SLOT_MS),end=new Date(+start+2*SLOT_MS);
  await Vehicle.collection.insertOne({_id:vehicle,userId:new mongoose.Types.ObjectId(driver.userId),archivedAt:null,connectorTypes:['type2'],__v:0});
  await Booking.collection.insertOne({_id:booking,driverId:new mongoose.Types.ObjectId(driver.userId),hostId:host,chargerId:charger,vehicleId:vehicle,connector:'type2',status:'confirmed',startsAt:start,endsAt:end,responseDeadline:new Date(+start-60000),pricePerKWhPaise:1000,powerKW:7.4,revision:1,idempotencyKey:'fixture_charging_booking',__v:0});
  await BookingSlot.insertMany(bookingSlots(start,end).map(startsAt=>({bookingId:booking,chargerId:charger,startsAt})));
  const {default:app}=await import('../src/app.js');
  const {generateAccessToken}=await import('../src/utils/jwt.js');
  server=app.listen(0,'127.0.0.1');
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  const base=`http://127.0.0.1:${server.address().port}/api/v1`;
  async function call(method,path,auth,expected,{json,bytes,headers={},origin=true,binary=false}={}){
    const response=await fetch(base+path,{method,headers:{...(auth?{Authorization:'Bearer '+generateAccessToken(auth.userId,true,auth.sessionId)}:{}),...(origin?{Origin:process.env.CORS_ORIGINS}:{}),...(json!==undefined?{'Content-Type':'application/json'}:{}),...headers},body:json!==undefined?JSON.stringify(json):bytes,signal:AbortSignal.timeout(30000)});
    assert.equal(response.status,expected,`${method} ${path}: HTTP status`);
    assert.equal(response.headers.get('cache-control'),'no-store');
    if(binary){assert.match(response.headers.get('content-type'),/^image\/png/);return {bytes:Buffer.from(await response.arrayBuffer()),digest:response.headers.get('x-evidence-digest'),readingWh:Number(response.headers.get('x-reading-wh'))};}
    const result=await response.json();assert.equal(result.success,expected<400);return result.data;
  }
  const check='/bookings/'+booking+'/check-in';
  const post=(path,auth,revision,expected=200)=>call('POST',path,auth,expected,{json:{revision}});
  await post(check,driver,1,404);
  process.env.CHARGING_API_TEST_ENABLED='true';
  await post(check,null,1,401);
  await call('POST',check,driver,403,{json:{revision:1},origin:false});
  await call('POST',check,driver,400,{json:{revision:1,unexpected:true}});
  await post(check,outsider,1,404);
  const checked=await post(check,driver,1);
  assert.equal((await post(check,driver,1)).id,checked.id);
  const root='/charging-sessions/'+checked.id;
  const detail=auth=>call('GET',root,auth,200);
  await call('GET',root,outsider,404);
  for(const auth of [driver,owner]){const d=await detail(auth);assert.equal(d.id,checked.id);for(const k of ['driverId','hostId','chargerId','vehicleId','digest','token','bytes','__v'])assert.equal(Object.hasOwn(d,k),false);}
  console.log('PASS: Actual app mounting, activation gate, authentication, origin and participant isolation');
  const issued=await post(root+'/authorization',driver,checked.revision);
  const verifyToken=(token,expected)=>call('POST',root+'/authorization/verify',owner,expected,{json:{revision:issued.revision,token}});
  await verifyToken(issued.token==='0'.repeat(64)?'1'.repeat(64):'0'.repeat(64),409);
  assert.equal((await ChargingAuthorization.findById(checked.id).lean()).attempts,1);
  await verifyToken(issued.token,200);await verifyToken(issued.token,409);
  const picture=await sharp({create:{width:32,height:24,channels:3,background:'#123456'}}).jpeg().toBuffer();
  const upload=(kind,revision,wh,expected=200,bytes=picture,type='image/jpeg')=>call('POST',root+'/readings/'+kind,owner,expected,{bytes,headers:{'Content-Type':type,'X-Session-Revision':String(revision),'X-Reading-Wh':String(wh)}});
  await upload('initial',issued.revision,1450200,415,picture,'application/octet-stream');
  await upload('initial',issued.revision,1450200,413,Buffer.alloc(2*1024*1024+1));
  const initial=await upload('initial',issued.revision,1450200);
  const evidencePath=(kind,r)=>root+'/readings/'+kind+'/'+r.readingId+'/evidence';
  const evidence=(kind,r,auth,expected=200)=>call('GET',evidencePath(kind,r),auth,expected,{headers:{'X-Session-Revision':String(r.revision)},binary:expected===200});
  const verify=(kind,r,auth,digest,accepted,expected=200)=>call('PATCH',root+'/readings/'+kind+'/'+r.readingId+'/verify',auth,expected,{json:{revision:r.revision,digest,accepted}});
  await evidence('initial',initial,outsider,404);
  const image=await evidence('initial',initial,driver);
  assert.equal(image.digest,initial.digest);assert.equal(image.readingWh,1450200);assert.equal((await sharp(image.bytes).metadata()).format,'png');
  await verify('initial',initial,owner,image.digest,true,404);
  await verify('initial',initial,driver,'0'.repeat(64),true,409);
  const ready=await verify('initial',initial,driver,image.digest,true);
  await post(root+'/start',driver,ready.revision,404);
  const active=await post(root+'/start',owner,ready.revision);
  const progress=revision=>call('GET',root+'/progress',driver,200,{headers:{'X-Session-Revision':String(revision)}});
  assert.equal((await progress(active.revision)).energyWh,0);
  const mid=await upload('intermediate',active.revision,1450201);
  assert.equal((await progress(mid.revision)).energyWh,0);
  const midImage=await evidence('intermediate',mid,driver);
  const confirmed=await verify('intermediate',mid,driver,midImage.digest,true);
  assert.equal((await progress(confirmed.revision)).energyWh,1);
  const stopped=await post(root+'/stop',driver,confirmed.revision);
  const final=await upload('final',stopped.revision,1450201);
  const finalImage=await evidence('final',final,driver);
  const verified=await verify('final',final,driver,finalImage.digest,true);
  const completed=await post(root+'/complete',owner,verified.revision);
  assert.equal(completed.energyConsumedWh,1);assert.equal(completed.electricityCostPaise,1);assert.equal(completed.platformFeePaise,null);
  assert.equal((await detail(driver)).status,'completed');
  assert.equal((await Booking.findById(booking).lean()).status,'completed');
  assert.equal((await Charger.findById(charger).lean()).availabilityStatus,'available');
  assert.equal(await BookingSlot.countDocuments({bookingId:booking}),0);
  console.log('PASS: HTTP authorization, binary evidence, verified progress, stop and atomic completion');
  // Driver previously made one authorization request. Remaining invalid requests consume the same bucket.
  for(let i=0;i<14;i++)await call('POST',root+'/authorization',driver,400,{json:{revision:'invalid'}});
  const limited=await fetch(base+root+'/authorization',{method:'POST',headers:{Authorization:'Bearer '+generateAccessToken(driver.userId,true,driver.sessionId),Origin:process.env.CORS_ORIGINS,'Content-Type':'application/json'},body:JSON.stringify({revision:0}),signal:AbortSignal.timeout(30000)});
  assert.equal(limited.status,429);await limited.arrayBuffer();
  console.log('PASS: Authorization rate limit');
  delete process.env.CHARGING_API_TEST_ENABLED;
  await call('GET',root,driver,404);
  console.log('ALL CONTROLLED CHARGING HTTP CHECKS PASSED');
} finally {
  try {if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}}
  finally {try {if(connected&&mongoose.connection.name===dbName){await mongoose.connection.dropDatabase();console.log('PASS: Temporary charging HTTP database removed');}}finally{await mongoose.disconnect();}}
}
