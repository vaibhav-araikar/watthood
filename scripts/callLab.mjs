// Step 346. Run only as a separate process from the repository root.
// The lab cannot accept a user database, URI, account, credential or folder.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {withDatabase} from './callLabDatabase.mjs';
import {pages,localHeaders,exerciseUI,findBrowser,until} from './callLabBrowser.mjs';

const root=process.cwd();
const load=path=>import(pathToFileURL(join(root,path)).href);
const prefix='/api/v1/bookings';
let phase='test arguments',hint='';
const stage=s=>{phase=s;hint='';};
const key=()=>randomBytes(32).toString('hex');
export function options(args){
  assert.equal(args.length,1);
  assert.ok(['--verify','--verify-pull-if-missing'].includes(args[0]));
  return args[0]==='--verify-pull-if-missing';
}
export function prepare(env){
  for(const name of Object.keys(env)){
    if(!/^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE|PROGRAMFILES|PROGRAMFILES\(X86\))$/i.test(name))delete env[name];
  }
  Object.assign(env,{NODE_ENV:'development',BOOKING_API_TEST_ENABLED:'true',
    CHARGING_API_TEST_ENABLED:'true',BOOKING_CONTACT_TEST_ENABLED:'true',
    CHARGING_AUTH_TEST_KEY:key(),JWT_ACCESS_SECRET:key()});
}
export function checkPublic(data,location=false){
  const text=JSON.stringify(data);
  assert.doesNotMatch(text,/900000000[123]|@example\.test|Synthetic test user|(?:tel|sms|mailto):/i);
  assert.doesNotMatch(text,/"(?:phone|mobile|email|token|recipient|owner|driverId|hostId|userId|privateContact|passwordHash|refreshTokenHash)"\s*:/i);
  if(!location)assert.doesNotMatch(text,/"(?:address|location|coordinates|postalCode|addressLine1)"\s*:/i);
}
export function reservation(now,offset,chargerId,vehicleId){
  const slot=1800000;
  const t=Math.ceil((now+offset)/slot)*slot;
  return {chargerId:String(chargerId),vehicleId:String(vehicleId),connector:'type2',
    startsAt:new Date(t).toISOString(),endsAt:new Date(t+slot).toISOString(),idempotencyKey:randomUUID()};
}
export function requester(origin){
  assert.match(origin,/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/);
  assert.ok(Number(new URL(origin).port)>0);
  return async(actor,path,status=200,body,opts={})=>{
    assert.match(path,/^\/(?:[a-f0-9]{24}(?:\/(?:contact(?:\/audio)?|accept|reject|cancel|location))?|calls\/incoming)?$/);
    const audio=Buffer.isBuffer(body);
    const headers={Origin:origin,'X-WattHood-Tab':opts.tab||actor?.tab||randomUUID()};
    if(actor)headers.Authorization='Bearer '+actor.token;
    if(audio)headers['X-WattHood-Call']=opts.callId;
    if(body)headers['Content-Type']=audio?'application/octet-stream':'application/json';
    const response=await fetch(origin+prefix+path,{headers,method:opts.method||(body?'POST':'GET'),
      body:audio?body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(25000)});
    const bytes=Buffer.from(await response.arrayBuffer());
    const accepted=[status].flat();
    if(!accepted.includes(response.status)){
      hint=' | expected HTTP '+accepted.join('/')+', received '+response.status;
      throw Error();
    }
    assert.match(response.headers.get('cache-control')||'',/no-store/);
    if(audio&&response.ok){
      if(response.status===204)assert.equal(bytes.length,0);
      else{
        assert.equal(bytes.length,12800);
        assert.match(response.headers.get('content-type')||'',/^application\/octet-stream/);
      }
      return bytes;
    }
    const result=JSON.parse(bytes.toString());
    checkPublic(result,path.endsWith('/location')&&response.ok);
    assert.equal(result.success,response.ok);
    return Array.isArray(status)?response.status:result.data;
  };
}

async function scenario({mongoose,generateAccessToken,models,origin,browser,tools}){
  const {User,AuthSession,Host,Charger,Vehicle,Booking,BookingSlot,ChargingSession,NotificationOutbox}=models;
  const oid=()=>new mongoose.Types.ObjectId();
  const now=new Date(),hostId=oid(),chargerId=oid(),vehicleId=oid();
  stage('creating isolated fixture collections and indexes');
  for(const model of Object.values(models)){
    await model.createCollection();
    await model.createIndexes();
  }
  stage('generated users, sessions and charger');
  async function actor(role,n){
    const userId=oid(),sessionId=oid();
    await User.collection.insertOne({_id:userId,role,accountStatus:'active',emailVerifiedAt:now,
      email:'call'+n+'@example.test',phone:'900000000'+n,name:'Synthetic test user',passwordHash:'fixture',__v:0});
    await AuthSession.collection.insertOne({_id:sessionId,userId,revokedAt:null,expiresAt:new Date(+now+3600000),
      refreshTokenHash:key(),__v:0});
    return {userId,sessionId,tab:randomUUID(),token:generateAccessToken(userId,true,sessionId)};
  }
  const d=await actor('driver',1),h=await actor('verified_host',2),other=await actor('driver',3);
  await Host.collection.insertOne({_id:hostId,userId:h.userId,status:'approved',__v:0});
  const rates={powerKW:7.4,pricePerKWhPaise:1000,currency:'INR'};
  await Charger.collection.insertOne({_id:chargerId,hostId,status:'approved',archivedAt:null,
    availabilityStatus:'available',acceptScheduledBookings:true,locationVerified:true,locationVerifiedAt:now,
    locationConfirmedAt:now,confirmsSafeAccess:true,location:{type:'Point',coordinates:[79,21]},
    address:{addressLine1:'Test Bay',city:'Mumbai',state:'Maharashtra',postalCode:'400001',country:'India'},
    connectorTypes:['type2'],configuration:{timeZone:'Asia/Kolkata',
      operatingHours:Array.from({length:7},(_,i)=>({day:i+1,opensAt:'00:00',closesAt:'24:00'}))},...rates,__v:0});
  await Vehicle.collection.insertOne({_id:vehicleId,userId:d.userId,archivedAt:null,connectorTypes:['type2'],__v:0});
  const send=requester(origin);
  const book=async offset=>{
    const row=await send(d,'/',201,reservation(+now,offset,chargerId,vehicleId));
    assert.equal(row.status,'requested');assert.equal(row.revision,0);return row.id;
  };
  const patch=(who,id,act,revision)=>send(who,'/'+id+'/'+act,200,{revision},{method:'PATCH'});
  const contact=(who,id,body,status=200)=>send(who,'/'+id+'/contact',status,body);
  const ring={action:'ring'},incoming='/calls/incoming';
  stage('reserve a future slot through the booking API');
  const id=await book(3600000);
  stage('privacy before acceptance and participant checks');
  await contact(null,id,undefined,401);await contact(other,id,undefined,404);
  await contact(d,id,ring,409);await send(d,'/'+id+'/location',404);
  await contact(h,id,{...ring,recipient:'synthetic'},400);
  assert.equal((await contact(d,id)).call.state,'off');
  stage('host acceptance and controlled location');
  assert.equal((await patch(h,id,'accept',0)).status,'confirmed');
  assert.equal((await send(d,'/'+id+'/location')).address.addressLine1,'Test Bay');
  await send(other,'/'+id+'/location',404);
  await send(h,'/'+id+'/location',404);
  assert.equal((await contact(d,id)).chat,false);
  assert.equal((await contact(h,id)).call.state,'idle');
  stage('separate booking outside the location time window');
  const far=await book(48*3600000);
  await patch(h,far,'accept',0);
  await send(d,'/'+far+'/location',404);
  stage('rejected reservation');
  const rejected=await book(5*3600000);
  assert.equal((await patch(h,rejected,'reject',0)).status,'rejected');
  await contact(d,rejected,ring,409);
  assert.equal((await contact(h,rejected)).chat,false);
  console.log('PASS | real booking routes | requested, confirmed, rejected, outsider denied, location window checked');
  await exerciseUI({browser,tools,origin,id,driver:d.token,host:h.token,stage});
  stage('server relay cleanup after browser hangup');
  await until(async()=>(await contact(d,id)).call.state==='idle',8000);
  stage('isolated invite, tab binding and exact PCM exchange');
  const callId=(await contact(d,id,ring)).call.id;
  const invite=(await send(h,incoming)).invite;
  assert.deepEqual(Object.keys(invite).sort(),['bookingId','callId','remainingMs','role']);
  assert.equal(invite.bookingId,id);assert.equal(invite.callId,callId);
  assert.equal((await send(other,incoming)).invite,null);
  await contact(other,id,{action:'accept',callId},404);
  const bytes=Buffer.alloc(12800,19);
  const frame=(who,status,tab)=>send(who,'/'+id+'/contact/audio',status,bytes,{callId,tab});
  await frame(d,403);
  await contact(h,id,{action:'accept',callId});
  await frame(other,404);await frame(d,403,randomUUID());
  await frame(d,204);assert.deepEqual(await frame(h,200),bytes);
  stage('active call cancelled through driver booking API');
  assert.equal((await patch(d,id,'cancel',1)).status,'cancelled');
  assert.equal(await BookingSlot.countDocuments({bookingId:id}),0);
  await frame(h,403);await frame(d,403);
  await send(d,'/'+id+'/location',404);
  for(const who of [d,h]){
    const p=await contact(who,id);assert.ok(p.call.state==='off'&&!p.chat&&!p.complete);
    await contact(who,id,ring,409);
    await contact(who,id,{action:'confirmEnd',sessionId:String(oid())},409);
  }
  console.log('PASS | no anonymous, outsider or wrong-tab voice | cancellation stopped audio, chat and location');
  stage('generated charging and meter states');
  const bid=oid(),sid=oid(),sessionId=String(sid);
  const bound={driverId:d.userId,hostId,vehicleId,chargerId,...rates,__v:0};
  const start=Math.floor((+now-3600000)/1800000)*1800000;
  await Booking.collection.insertOne({_id:bid,...bound,connector:'type2',startsAt:new Date(start),
    endsAt:new Date(start+1800000),responseDeadline:new Date(start-60000),status:'in_progress',
    revision:2,idempotencyKey:randomUUID()});
  await ChargingSession.collection.insertOne({_id:sid,...bound,bookingId:bid,checkedInAt:new Date(start),
    startedAt:new Date(start+60000),initialReadingId:oid(),status:'in_progress',revision:1});
  const ack={action:'confirmEnd',sessionId},msg={action:'send',sessionId,code:'thanks',sequence:0};
  const chat=(who,body,status)=>contact(who,String(bid),body,status);
  assert.equal((await chat(d)).call.state,'idle');
  await chat(d,ack,409);
  await ChargingSession.collection.updateOne({_id:sid},{$set:{endedAt:new Date(start+1500000),
    status:'awaiting_final_verification',revision:2}});
  await chat(d,ring,409);await chat(h,ack,409);await chat(d,msg,409);
  await ChargingSession.collection.updateOne({_id:sid},{$set:{status:'completed',energyConsumedWh:4000,
    electricityCostPaise:4000,finalReadingId:oid(),revision:3}});
  await Booking.collection.updateOne({_id:bid},{$set:{status:'completed',revision:3}});
  stage('dual end confirmation and approved message codes');
  await chat(h,ring,409);await chat(other,ack,404);
  assert.equal((await chat(d,ack)).chat,false);
  await chat(d,ack,409);await chat(h,msg,409);
  assert.equal((await chat(h,ack)).chat,true);
  await chat(h,{...msg,text:'unapproved'},400);
  await chat(h,{...msg,code:'https://example.test'},400);
  await chat(h,{...msg,attachment:'fixture'},400);
  stage('atomic duplicate send and restricted history');
  const results=await Promise.all([chat(d,msg,[200,409]),chat(d,msg,[200,409])]);
  assert.deepEqual(results.sort(),[200,409]);
  const reply=await chat(h,{...msg,sequence:1,code:'goodbye'});
  assert.deepEqual(reply.messages.map(m=>[m.sender,m.code]),[['driver','thanks'],['host','goodbye']]);
  assert.deepEqual((await chat(d)).messages,reply.messages);
  assert.ok(!Object.hasOwn(await ChargingSession.findById(sid).lean(),'privateContact'));
  console.log('PASS | completed fixture and both confirmations required | only quick messages | duplicate stored once');
  stage('revoked caller session and notification isolation');
  const previous=(await contact(h,far,ring)).call.id;
  assert.equal((await send(d,incoming)).invite.callId,previous);
  await AuthSession.collection.updateOne({_id:h.sessionId},{$set:{revokedAt:new Date()}});
  assert.equal((await send(d,incoming)).invite,null);
  await contact(d,far,{action:'accept',callId:previous},409);
  await send(h,incoming,401);
  assert.equal(await NotificationOutbox.countDocuments({state:'pending'}),7);
  assert.equal(await NotificationOutbox.countDocuments(),7);
  console.log('PASS | revoked session refused | seven synthetic booking events held | no notification worker');
}

async function main(){
  const pull=options(process.argv.slice(2));
  prepare(process.env);
  stage('locating Chrome or Edge');
  const browser=findBrowser();assert.ok(browser);
  stage('loading installed backend dependencies and booked routes');
  const require=createRequire(join(root,'backend/package.json'));
  const mongoose=require('mongoose'),express=require('express');
  const {default:router}=await load('backend/src/routes/booking.routes.js');
  const {generateAccessToken}=await load('backend/src/utils/jwt.js');
  const models={};
  for(const name of ['user','host','charger','vehicle','authSession','booking','bookingSlot',
      'bookingLocationAccess','chargingSession','notificationOutbox']){
    const {default:model}=await load('backend/src/models/'+name+'.model.js');
    models[name[0].toUpperCase()+name.slice(1)]=model;
  }
  assert.equal(mongoose.connection.readyState,0);
  const tools=await load('scripts/stagingBrowser.mjs'),linux=await load('scripts/stagingLinux.mjs');
  const files=pages(root);
  const cli=process.platform==='win32'?'docker.exe':'docker';
  await withDatabase({linux,cli,pull,mongoose,stage},async()=>{
    stage('starting isolated booking server on loopback');
    const app=express();
    app.disable('x-powered-by');
    app.use((req,res,next)=>localHeaders(req.socket.localPort,req,res,next));
    app.use((req,res,next)=>{
      const page=files.get(req.originalUrl);
      if(!page||req.method!=='GET')return next();
      res.type(page.type).send(page.text);
    });
    app.use(prefix,express.json({limit:'8kb'}),router);
    app.use((err,req,res,next)=>{
      const code=Number.isInteger(err.status)&&err.status>=400&&err.status<=599?err.status:500;
      res.status(code).json({success:false});
    });
    const server=createServer(app);
    server.listen(0,'127.0.0.1');await once(server,'listening');
    try{
      const origin='http://127.0.0.1:'+server.address().port;
      process.env.CORS_ORIGINS=origin;
      await scenario({mongoose,generateAccessToken,models,origin,browser,tools});
    }finally{
      const closed=new Promise(r=>server.close(r));
      server.closeAllConnections();await closed;
    }
  });
  console.log('PASS | Step 346 local call lab | two browsers, generated audio, disposable MongoDB | server closed');
}
if(import.meta.main) {
  try{await main();}
  catch(e){
    const code=['MODULE_NOT_FOUND','ERR_MODULE_NOT_FOUND','ETIMEDOUT','ENOENT','ECONNREFUSED','EACCES','ERR_ASSERTION'].includes(e?.code)?' | '+e.code:'';
    console.error('STOP | '+phase+hint+code+' | No credential or database details are needed. RELEASE HOLD.');
    process.exitCode=1;
  }
}
