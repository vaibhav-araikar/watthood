// Local browser acceptance only. No dotenv import or ordinary database configuration.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {createServer} from 'node:net';
import mongoose from 'mongoose';
import express from 'express';

const uri=process.env.WATTHOOD_TEST_MONGO_URI;
assert.ok(uri && /^mongodb(?:\+srv)?:\/\//.test(uri),'Dedicated MongoDB test URI required');
assert.ok(process.stdin.isTTY,'Run interactively from a terminal');
const dbName='wh_test_chbrowser_'+randomBytes(8).toString('hex');
assert.ok(Buffer.byteLength(dbName)<=38);
const frontend=fileURLToPath(new URL('../../frontend/',import.meta.url));
const vite=fileURLToPath(new URL('../../frontend/node_modules/vite/bin/vite.js',import.meta.url));
assert.ok(existsSync(vite),'Install frontend dependencies first');
const origin='http://127.0.0.1:5188';
const secret=()=>randomBytes(32).toString('hex');
// Override sensitive configuration in this process only. Never load backend/.env.
Object.assign(process.env,{NODE_ENV:'development',BOOKING_API_TEST_ENABLED:'true',CHARGING_API_TEST_ENABLED:'true',CHARGING_AUTH_TEST_KEY:secret(),MONGODB_DB_NAME:dbName,CORS_ORIGINS:origin,JWT_ACCESS_SECRET:secret(),OTP_HASH_SECRET:secret(),ADMIN_AUTH_ENABLED:'false',OTP_DELIVERY_MODE:'disabled'});
delete process.env.MONGODB_URI;
delete process.env.WATTHOOD_TEST_MONGO_URI;
for(const key of ['RESEND_API_KEY','EMAIL_FROM','GMAIL_USER','GMAIL_APP_PASSWORD'])delete process.env[key];
let server,child,expiration,notifications,ownsDatabase=false,reader,fixtureDir;
let stopResolve;
const stopped=new Promise(resolve=>{stopResolve=resolve;});
const stop=()=>stopResolve();
process.once('SIGINT',stop);process.once('SIGTERM',stop);
const oid=()=>new mongoose.Types.ObjectId();
try{
  // Fail before creating fixtures if the dedicated browser port is occupied.
  const probe=createServer();
  probe.listen(5188,'127.0.0.1');
  await once(probe,'listening');
  await new Promise(resolve=>probe.close(resolve));
  await mongoose.connect(uri,{dbName,serverSelectionTimeoutMS:10000});
  assert.equal(mongoose.connection.name,dbName);
  assert.equal((await mongoose.connection.db.listCollections().toArray()).length,0,'Refusing to use an existing database');
  ownsDatabase=true;
  const {default:app}=await import('../src/app.js');
  const {hashPassword}=await import('../src/utils/password.js');
  const {bookingSlots,SLOT_MS}=await import('../src/utils/booking.js');
  const {bookingApiEnabled}=await import('../src/utils/bookingApi.js');
  const {verifyReservationIndexes}=await import('../src/services/bookingReservation.service.js');
  const {expireRequestedBookings}=await import('../src/services/bookingLifecycle.service.js');
  const {processBookingNotifications}=await import('../src/services/notificationDelivery.service.js');
  const {startBookingScheduler}=await import('../src/utils/bookingScheduler.js');
  const {startNotificationWorker}=await import('../src/utils/notificationWorker.js');
  assert.equal(bookingApiEnabled(process.env,mongoose.connection.name),true);
  for(const model of Object.values(mongoose.models))await model.createIndexes();
  await verifyReservationIndexes();
  const User=mongoose.model('User'),Host=mongoose.model('Host'),Charger=mongoose.model('Charger'),Vehicle=mongoose.model('Vehicle');
  const now=new Date(),driver=oid(),owner=oid(),host=oid(),charger=oid();
  const password='WhTest!'+randomBytes(12).toString('hex');
  const passwordHash=await hashPassword(password);
  await User.collection.insertMany([{_id:driver,name:'Synthetic Driver',email:'driver@example.test',phone:'+919000000001',role:'driver',accountStatus:'active',emailVerifiedAt:now,passwordHash,createdAt:now,updatedAt:now},{_id:owner,name:'Synthetic Host',email:'host@example.test',phone:'+919000000002',role:'verified_host',accountStatus:'active',emailVerifiedAt:now,passwordHash,createdAt:now,updatedAt:now}]);
  await Host.collection.insertOne({_id:host,userId:owner,status:'approved',createdAt:now,updatedAt:now});
  const vehicle=await Vehicle.create({userId:driver,manufacturer:'Synthetic',model:'EV',nickname:'Test EV',vehicleType:'car',batteryCapacityKWh:40,connectorTypes:['type2'],isDefault:true});
  await Charger.collection.insertOne({_id:charger,hostId:host,name:'Synthetic Test Charger',status:'approved',archivedAt:null,availabilityStatus:'available',acceptScheduledBookings:true,locationVerified:true,locationVerifiedAt:now,locationConfirmedAt:now,confirmsSafeAccess:true,chargingType:'ac',connectorTypes:['type2'],powerKW:7.4,pricePerKWhPaise:1000,currency:'INR',location:{type:'Point',coordinates:[79.08,21.14]},address:{addressLine1:'Synthetic test address - do not visit',city:'Nagpur',state:'Maharashtra',postalCode:'440001',country:'India'},configuration:{timeZone:'Asia/Kolkata',operatingHours:Array.from({length:7},(_,i)=>({day:i+1,opensAt:'00:00',closesAt:'24:00'}))},createdAt:now,updatedAt:now});
  const Booking=mongoose.model('Booking'),BookingSlot=mongoose.model('BookingSlot');
  const booking=oid(),start=new Date(Math.floor(Date.now()/SLOT_MS)*SLOT_MS),end=new Date(+start+4*SLOT_MS);
  await Booking.collection.insertOne({_id:booking,driverId:driver,hostId:host,chargerId:charger,vehicleId:vehicle._id,connector:'type2',status:'confirmed',startsAt:start,endsAt:end,responseDeadline:new Date(+start-60000),pricePerKWhPaise:1000,powerKW:7.4,currency:'INR',revision:1,createdAt:now,updatedAt:now,__v:0});
  await BookingSlot.insertMany(bookingSlots(start,end).map(startsAt=>({bookingId:booking,chargerId:charger,startsAt})));
  fixtureDir=await mkdtemp(join(tmpdir(),'watthood-charge-'));
  for(const [name,value] of [['initial','1450.200'],['intermediate','1450.201'],['final','1450.202']]){
    // Synthetic evidence only, never a real meter photograph.
    const svg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240"><rect width="640" height="240" fill="#14221b"/><text x="24" y="48" fill="white" font-size="24">SYNTHETIC TEST METER - ${name}</text><text x="24" y="145" fill="#38e88a" font-size="52">${value} kWh</text></svg>`);
    await writeFile(join(fixtureDir,name+'.png'),await sharp(svg).png().toBuffer());
  }
  // Expose only booking journey routes. No email, upload, admin or account mutation routes.
  const local=express();
  local.use((req,res,next)=>{
    const p=req.path,m=req.method;
    const authRead=/^\/api\/v1\/auth\/(me|permissions|account-preferences|notification-preferences)$/;
    const authWrite=/^\/api\/v1\/auth\/(login|refresh|logout)$/;
    const booking=/^\/api\/v1\/(bookings|notifications|charging-sessions)(\/|$)/;
    const reads=/^\/api\/v1\/(discovery|vehicles|hosts|chargers)(\/|$)/;
    if(m==='OPTIONS'||(m==='GET'&&(p==='/api/v1/health'||authRead.test(p)||reads.test(p)))||(m==='POST'&&authWrite.test(p))||(booking.test(p)&&['GET','POST','PATCH'].includes(m)))return next();
    res.status(404).json({success:false,message:'Unavailable in browser test environment'});
  });
  local.use(app);
  server=local.listen(0,'127.0.0.1');await once(server,'listening');
  const api=`http://127.0.0.1:${server.address().port}/api/v1`;
  // Check actual password login and discovery before exposing the browser instructions.
  async function login(email){const r=await fetch(api+'/auth/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({identifier:email,password}),signal:AbortSignal.timeout(15000)});assert.equal(r.status,200,'Fixture login failed');const b=await r.json();assert.ok(b.data?.accessToken,'Missing access token');return b.data.accessToken;}
  const token=await login('driver@example.test');const hostToken=await login('host@example.test');
  for(const [access,role] of [[token,'driver'],[hostToken,'host']]){const response=await fetch(api+'/charging-sessions/by-booking/'+booking,{headers:{Authorization:'Bearer '+access,Origin:origin},signal:AbortSignal.timeout(15000)});assert.equal(response.status,200,'Charging recovery smoke failed');const data=(await response.json()).data;assert.equal(data.role,role);assert.equal(data.session,null);if(role==='driver')assert.ok(data.actions.includes('check_in'));}
  console.log('PASS: Actual login and charging recovery for both roles');
  const r=await fetch(api+'/discovery/nearby?lat=21.14&lng=79.08&radiusKm=5',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
  assert.equal(r.status,200,'Fixture discovery failed');assert.ok((await r.json()).data.chargers.some(c=>String(c._id)===String(charger)),'Synthetic charger missing');
  expiration=startBookingScheduler({expire:expireRequestedBookings});
  notifications=startNotificationWorker({processBatch:processBookingNotifications,intervalMs:5000});
  // Child inherits OS settings only; database URI and signing secrets never reach Vite.
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|USERPROFILE|HOME|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH|LANG|LC_.*)$/i.test(k)));
  env.VITE_API_BASE_URL=api;
  child=spawn(process.execPath,[vite,'--host','127.0.0.1','--port','5188','--strictPort'],{cwd:frontend,env,stdio:['ignore','inherit','inherit'],windowsHide:true});
  child.once('error',stop);child.once('exit',stop);
  let ready=false;
  for(let i=0;i<40;i++){
    if(child.exitCode!==null||child.signalCode!==null)break;
    try{const response=await fetch(origin+'/@vite/client',{signal:AbortSignal.timeout(1000)});if(response.ok && (await response.text()).includes('vite')){ready=true;break;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  assert.ok(ready&&child.exitCode===null,'Frontend startup failed');
  console.log('\nPASS: Synthetic login and discovery smoke checks');
  console.log('Browser URL: '+origin+'\nDriver: driver@example.test\nHost: host@example.test\nTemporary password (both): '+password+'\nSearch latitude 21.14, longitude 79.08, radius 5 km.\nSynthetic charger only; do not visit.\nTemporary database: '+dbName);
  console.log('Driver charging URL: '+origin+'/bookings/'+booking+'/charging');
  console.log('Host charging URL: '+origin+'/host/bookings/'+booking+'/charging');
  console.log('Synthetic meter files: '+fixtureDir+' (initial.png 1450.200; intermediate.png 1450.201; final.png 1450.202 kWh)');
  console.log('Open driver and host in separate browser profiles. Copy token before hiding driver tab. Press Enter here only when finished.');
  reader=createInterface({input:process.stdin,output:process.stdout});reader.once('line',stop);reader.once('close',stop);
  await stopped;
  const session=await mongoose.model('ChargingSession').findOne({bookingId:booking}).lean();
  if(session?.status==='completed'){assert.equal(session.energyConsumedWh,2);assert.equal(session.electricityCostPaise,2);assert.equal(session.platformFeePaise,null);assert.equal((await Booking.findById(booking).lean()).status,'completed');assert.equal((await Charger.findById(charger).lean()).availabilityStatus,'available');assert.equal(await BookingSlot.countDocuments({bookingId:booking}),0);console.log('PASS: Browser fixture completed with correct electricity subtotal, occupancy and slot release');}else{console.log('INCOMPLETE: Browser fixture did not reach completed state');process.exitCode=1;}
} catch(error){console.error('Browser test startup/run failed:',error.name);process.exitCode=1;}
finally{
  reader?.close();
  if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit').catch(()=>{});child.kill();await Promise.race([exited,new Promise(resolve=>setTimeout(resolve,3000))]);}
  try{
    await Promise.all([expiration?.stop(),notifications?.stop()]);
    if(server){server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));}
    if(ownsDatabase&&mongoose.connection.readyState===1&&mongoose.connection.name===dbName){await mongoose.connection.dropDatabase();console.log('PASS: Temporary browser database removed');}
  }finally{await mongoose.disconnect();if(fixtureDir)await rm(fixtureDir,{recursive:true,force:true});}
  process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);
}
