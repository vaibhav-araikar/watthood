import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {runInNewContext} from 'node:vm';
import {randomUUID} from 'node:crypto';
import {contactPolicy as policy, nextContact, quickMessages, validateCommand,
  frameBytes, localContactEnabled,limit} from '../backend/src/utils/bookingPrivacy.js';
import {createVoiceRelay} from '../backend/src/utils/bookingVoice.js';
import {publicBooking} from '../backend/src/utils/bookingApi.js';
import {publicSession} from '../backend/src/utils/chargingApi.js';
import {privateLocation,locationAllowed,LOCATION_LEAD_MS} from '../backend/src/utils/bookingLocation.js';
import {watchContact} from '../frontend/src/utils/bookingContact.js';

const id=c=>c.repeat(24);
const B=id('a'),S=id('b'),D=id('c'),H=id('d'),O=id('e');
const ack={action:'confirmEnd',sessionId:S};
const send={action:'send',sessionId:S,code:'thanks',sequence:0};
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
function sample(status='confirmed') {
  const now=new Date(),at=m=>new Date(+now+m*60000);
  const account={accountStatus:'active',emailVerifiedAt:at(-2000)};
  const common={driverId:D,hostId:H,chargerId:id('1'),vehicleId:id('2')};
  const c={now,userId:D,driver:{...account,_id:D,role:'driver'},owner:{...account,_id:O,role:'verified_host'},
    host:{_id:H,userId:O,status:'approved'},booking:{...common,_id:B,status,startsAt:at(-60),endsAt:at(60),revision:4},
    charger:{_id:id('1'),hostId:H,archivedAt:null,status:'approved',availabilityStatus:'available',
      locationVerified:true,locationVerifiedAt:at(-100),locationConfirmedAt:at(-110),confirmsSafeAccess:true,
      address:{addressLine1:'Flat 8, Gate 3',city:'Mumbai',state:'Maharashtra',postalCode:'400001',country:'India'},
      location:{type:'Point',coordinates:[72.88,19.03]}},charging:null};
  if(['in_progress','completed'].includes(status)){
    c.charging={...common,_id:S,bookingId:B,status,checkedInAt:at(-59),startedAt:at(-55),initialReadingId:id('3'),revision:9};
    if(status==='completed') Object.assign(c.charging,{endedAt:at(-10),finalReadingId:id('4'),
      energyConsumedWh:4000,electricityCostPaise:3200});
  }
  return c;
}
function write(c,userId,body=ack){
  c.charging.privateContact=nextContact({...c,userId},body);
  return policy({...c,userId});
}
function chat(){
  const c=sample('completed');
  write(c,O);write(c,D);
  return c;
}
test('loopback, booking, charging, contact and dedicated database gates are cumulative',()=>{
  const e={NODE_ENV:'development',CHARGING_AUTH_TEST_KEY:'a'.repeat(64),BOOKING_API_TEST_ENABLED:'true',
    CHARGING_API_TEST_ENABLED:'true',BOOKING_CONTACT_TEST_ENABLED:'true'};
  const allow=(env=e,db='wh_test_local',addr='::1')=>localContactEnabled(env,db,addr);
  assert.equal(allow(),true);
  for(const k of Object.keys(e))assert.equal(allow({...e,[k]:undefined}),false);
  assert.equal(allow({...e,WATTHOOD_ENV:'staging'}),false);
  assert.equal(allow(e,'watthood'),false);
  assert.equal(allow(e,'wh_test_local','192.0.2.1'),false);
});
for(const status of ['requested','cancelled','rejected','expired','no_show','unknown']){
  test(status+' never grants location, chat or calls, even after a stale completion',()=>{
    const c=chat();
    c.booking.status=status;
    for(const userId of [O,D]){
      const p=policy({...c,userId});
      assert.ok(!p.complete&&!p.chat&&!p.voice&&!p.sessionId&&!p.messages.length);
      assert.throws(()=>write(c,userId,send));
    }
    assert.equal(locationAllowed(c),false);
  });
}
test('accepted booking allows voice independently of location permission',()=>{
  const c=sample();
  c.now=new Date(+c.booking.startsAt-LOCATION_LEAD_MS-1);
  assert.ok(policy(c).voice&&!policy(c).chat&&!locationAllowed(c));
  c.now=new Date(+c.now+1);
  assert.equal(locationAllowed(c),true);
  c.now=c.booking.endsAt;
  assert.ok(!policy(c).voice&&!locationAllowed(c));
});
test('location requires the booked driver, safe charger and verified host',()=>{
  for(const patch of [{driver:{_id:O}},{owner:{role:'driver'}},{host:{status:'pending'}},
    {charger:{locationVerified:false}},{charger:{confirmsSafeAccess:false}},{charger:{archivedAt:new Date()}}]){
    const c=sample();
    for(const [k,v] of Object.entries(patch))Object.assign(c[k],v);
    assert.equal(locationAllowed(c),false);
  }
});
test('exact address rejects contact-like text, omits unrelated private fields',()=>{
  const c=sample().charger;
  c.address.phone='masked';c.phone='masked';
  assert.ok(privateLocation(c));
  assert.ok(!JSON.stringify(privateLocation(c)).includes('masked'));
  for(const addressLine2 of ['९८७६५ ४३२१०','98-76-54 32 10','https://example.com','name@example.com']){
    assert.equal(privateLocation({...c,address:{...c.address,addressLine2}}),null);
  }
});
test('ordinary API projections never return peer numbers, address, chat or account details',()=>{
  const c=chat();
  for(const [fn,row] of [[publicBooking,c.booking],[publicSession,c.charging]]){
    const result=fn({...row,phone:'private',hostPhone:'private',address:'private',user:'private',email:'private'});
    for(const k of ['driverId','hostId','privateContact','phone','address','user','email','hostPhone'])assert.ok(!(k in result));
  }
});
test('no impersonation or cross-booking lookup',()=>{
  const c=sample('completed');
  for(const userId of [H,id('9'),undefined])assert.throws(()=>policy({...c,userId}));
  for(const key of ['bookingId','driverId','hostId','chargerId','vehicleId'])
    assert.throws(()=>policy({...c,charging:{...c.charging,[key]:id('9')}}));
  assert.throws(()=>policy({...c,owner:c.driver}));
  assert.throws(()=>policy({...c,driver:{...c.driver,accountStatus:'suspended'}}));
  assert.throws(()=>policy({...c,booking:{...c.booking,safetyCancelledBy:id('8')}}));
});
test('voice continues through check-in and live charging, ends on first stop',()=>{
  const c=sample('in_progress');
  assert.ok(policy(c).voice);
  assert.throws(()=>write(c,D));
  for(const status of ['awaiting_arrival','checked_in','awaiting_authorization','ready_to_start']){
    assert.ok(policy({...c,booking:{...c.booking,status:'confirmed'},charging:{...c.charging,status,startedAt:null}}).voice);
  }
  c.charging.endedAt=c.now;
  for(const status of ['in_progress','awaiting_final_verification','disputed','completed']){
    c.charging.status=status;
    assert.ok(!policy(c).voice&&!policy(c).chat);
    assert.throws(()=>write(c,D));
  }
});
test('a completed label alone and missing or contradictory final readings cannot unlock chat',()=>{
  for(const patch of [{finalReadingId:id('3')},{checkedInAt:null},{startedAt:null},{endedAt:null},
    {energyConsumedWh:-1},{electricityCostPaise:null},{status:'disputed'}]){
    const c=sample('completed');
    Object.assign(c.charging,patch);
    assert.throws(()=>write(c,D));
  }
});
for(const [first,second] of [[D,O],[O,D]]){
  test((first===D?'driver':'host')+' first, repeating one confirmation never substitutes for the other',()=>{
    const c=sample('completed');
    assert.ok(!policy(c).chat&&!policy(c).voice);
    assert.throws(()=>write(c,first,send));
    assert.ok(!write(c,first).chat);
    assert.throws(()=>write(c,first));
    assert.throws(()=>write(c,second,send));
    assert.equal(write(c,second).chat,true);
    const p=write(c,first,send);
    assert.deepEqual(p.messages,[{sender:first===D?'driver':'host',code:'thanks',text:quickMessages.thanks}]);
    assert.throws(()=>write(c,first,send));
    assert.throws(()=>write(c,first,{...send,sequence:1,sessionId:id('1')}));
    assert.equal(write(c,second,{...send,sequence:1}).messages.length,2);
  });
}
test('stale confirmations cannot survive a different end, participant or final reading',()=>{
  for(const patch of [{end:new Date(0)},{final:id('0')},{owner:D},{driver:O}]){
    const c=chat();
    Object.assign(c.charging.privateContact,patch);
    assert.throws(()=>policy(c));
  }
});
test('only approved codes and exact command fields, no text, uploads, phone, links or sender spoofing',()=>{
  for(const extra of ['url','phone','text','attachment','html','role','recipient','sender','bookingId']){
    assert.throws(()=>validateCommand({...send,[extra]:'https://example.com'}));
    assert.throws(()=>validateCommand({...ack,[extra]:true}));
  }
  for(const code of ['__proto__','constructor','9876543210','thanks ','hello','https://example.com',[],null])
    assert.throws(()=>validateCommand({...send,code}));
  for(const [code,text] of Object.entries(quickMessages)){
    assert.doesNotMatch(text,/[\d@:/]/);
    assert.equal(write(chat(),D,{...send,code}).messages[0].text,text);
  }
});
test('session message capacity and corrupted storage both fail closed',()=>{
  const c=chat();
  for(let sequence=0;sequence<limit;sequence++)write(c,D,{...send,sequence});
  assert.throws(()=>write(c,D,{...send,sequence:limit}));
  c.charging.privateContact.messages[0].code='other';
  assert.throws(()=>policy(c));
});
function voice(){
  let t=0;
  const r=createVoiceRelay(()=>t);
  const d={id:B,role:'driver',tab:randomUUID(),user:D,session:id('1'),binding:'pair',voice:true};
  const h={...d,role:'host',tab:randomUUID(),user:O,session:id('2')};
  const callId=r.handle(d,{action:'ring'}).id;
  const accept={action:'accept',callId};
  return {r,d,h,callId,accept,tick:ms=>{t+=ms;}};
}
const frame=()=>Buffer.alloc(frameBytes,42);
test('callee-only answer, no audio before acceptance, decline, stale ring and duplicate ring',()=>{
  const {r,d,h,callId,accept}=voice();
  assert.equal(r.handle(h).state,'incoming');
  assert.throws(()=>r.handle(d,accept));
  assert.throws(()=>r.handle(h,{action:'ring'}));
  assert.throws(()=>r.exchange(h,callId,frame()));
  assert.equal(r.handle(h,{action:'decline',callId}).state,'idle');
  assert.throws(()=>r.handle(h,accept));
});
test('both audio directions work, correct session, account, call and tab required',()=>{
  const {r,d,h,callId,accept}=voice();
  r.handle(h,accept);
  for(const patch of [{id:S},{user:D},{tab:randomUUID()},{session:id('9')}]){
    assert.throws(()=>r.exchange({...h,...patch},callId,frame()));
  }
  assert.throws(()=>r.exchange(d,randomUUID(),frame()));
  assert.throws(()=>r.exchange(d,callId,Buffer.alloc(1)));
  assert.equal(r.exchange(d,callId,frame()),null);
  assert.deepEqual(r.exchange(h,callId,frame()),frame());
  assert.deepEqual(r.exchange(d,callId,frame()),frame());
  r.handle(h,{action:'hangup',callId});
  assert.throws(()=>r.exchange(d,callId,frame()));
});
test('expired frames, stalled call and unanswered invitation expire',()=>{
  const {r,d,h,callId,accept,tick}=voice();
  r.handle(h,accept);r.exchange(d,callId,frame());
  tick(1200);
  assert.equal(r.exchange(h,callId,frame()),null);
  tick(5001);
  assert.equal(r.handle(d).state,'idle');
  r.handle(d,{action:'ring'});tick(30000);
  assert.equal(r.handle(h).state,'idle');
});
test('stop, cancellation, binding change and server restart block old voice grants',()=>{
  for(const patch of [{voice:false},{binding:'other'}]){
    const {r,d,h,callId,accept}=voice();
    r.handle(h,accept);
    r.exchange(d,callId,frame());
    r.handle({...d,...patch});
    assert.throws(()=>r.exchange(h,callId,frame()));
    assert.throws(()=>createVoiceRelay().exchange(d,callId,frame()));
  }
});

test('the real service derives two identity-bound confirmations and rejects revoked audio sessions with model doubles',async()=>{
  let c=sample(),revoked='',writes=0;
  const result=value=>({select(){return this;},session(){return this;},lean(){return structuredClone(value);}});
  const model=get=>({findById:k=>result(get(k)),updateOne:async()=>({modifiedCount:1})});
  const tx={};
  const mocks={
    mongoose:{isObjectIdOrHexString:v=>/^[0-9a-f]{24}$/.test(v),connection:{transaction:fn=>fn(tx)}},
    booking:model(k=>k===B?c.booking:null),host:model(()=>c.host),charger:model(()=>c.charger),
    user:model(k=>k===D?c.driver:c.owner),
    authSession:{...model(),exists:filter=>({session:async()=>filter.userId!==revoked})},
    chargingSession:{findOne:({bookingId})=>result(bookingId===B?c.charging:null),
      updateOne:async(filter,change,options)=>{
        assert.equal(filter._id,S);
        assert.equal(filter.bookingId,B);
        assert.equal(filter.status,'completed');
        assert.equal(options.session,tx);
        assert.equal(options.runValidators,true);
        assert.deepEqual(Object.keys(change.$set),['privateContact']);
        c.charging.privateContact=structuredClone(change.$set.privateContact);
        writes++;
        return {modifiedCount:1};
      }}
  };
  const url=new URL('../backend/src/services/bookingContact.service.js',import.meta.url).href;
  const tag='__wh_'+randomUUID().replaceAll('-','');
  globalThis[tag]=mocks;
  const hooks=registerHooks({resolve(path,ctx,next){
    const key=path==='mongoose'?'mongoose':path.match(/\/models\/(\w+)\.model\.js$/)?.[1];
    if(ctx.parentURL===url&&key&&Object.hasOwn(mocks,key)){
      return {shortCircuit:true,url:'data:text/javascript,export default globalThis.'+tag+'.'+key};
    }
    return next(path,ctx);
  }});
  try{
    const {contactRequest:request,contactAudio:audio,incomingCall:inboxCall}=await import(url);
    const d={scope:'account',userId:D,sessionId:id('6')},h={...d,userId:O,sessionId:id('7')};
    const a=randomUUID(),b=randomUUID();
    await assert.rejects(request({...d,scope:'admin'},B,a));
    await assert.rejects(request({...d,userId:id('5')},B,a));
    await assert.rejects(request(h,S,b));
    await assert.rejects(request(h,B,b,ack));
    const ring=await request(h,B,b,{action:'ring'});
    const callId=ring.call.id;
    assert.deepEqual(await inboxCall(h,b),{invite:null});
    const invite=(await inboxCall(d,a)).invite;
    assert.deepEqual(Object.keys(invite).sort(),['bookingId','callId','remainingMs','role']);
    assert.equal(invite.bookingId,B);assert.equal(invite.callId,callId);
    assert.equal(invite.role,'driver');assert.ok(invite.remainingMs>0&&invite.remainingMs<=30000);
    assert.deepEqual(await inboxCall({...d,userId:id('9')},a),{invite:null});
    await request(d,B,a,{action:'accept',callId});
    assert.deepEqual(await inboxCall(d,a),{invite:null});
    assert.equal(await audio(d,B,a,callId,frame()),null);
    assert.deepEqual(await audio(h,B,b,callId,frame()),frame());
    revoked=O;
    await assert.rejects(audio(d,B,a,callId,frame()));
    revoked='';
    assert.equal((await request(d,B,a)).call.state,'idle');
    const second=await request(h,B,b,{action:'ring'});
    revoked=O;
    await assert.rejects(request(d,B,a,{action:'accept',callId:second.call.id}));
    assert.deepEqual(await inboxCall(d,a),{invite:null});
    revoked='';
    await request(d,B,a,{action:'ring'});
    c.booking.status='cancelled';
    assert.deepEqual(await inboxCall(h,b),{invite:null});
    c=sample('completed');
    assert.equal((await request(d,B,a,ack)).chat,false);
    await assert.rejects(request(d,B,a,ack));
    assert.equal((await request(h,B,b,ack)).chat,true);
    await request(d,B,a,send);
    const inbox=await request(h,B,b);
    assert.equal(inbox.messages[0].sender,'driver');
    assert.equal(inbox.choices.thanks,quickMessages.thanks);
    assert.doesNotMatch(JSON.stringify(inbox),/phone|email|address|driverId|ownerId|privateContact|coordinates/i);
    c.booking.status='cancelled';
    assert.deepEqual((await request(d,B,a)).messages,[]);
    await assert.rejects(request(d,B,a,{...send,sequence:1}));
    assert.equal(writes,3);
  }finally{hooks.deregister();delete globalThis[tag];}
});
test('microphone worklet emits fixed mono frames at two input rates, without a device',()=>{
  for(const sampleRate of [44100,48000]){
    let Processor,bytes;
    runInNewContext(source('frontend/src/utils/voiceCapture.js'),{sampleRate,
      AudioWorkletProcessor:class{port={postMessage:data=>{bytes=data;}};},
      registerProcessor:(name,cls)=>{assert.equal(name,'watthood-capture');Processor=cls;}});
    const instance=new Processor();
    for(let n=0;n<sampleRate*0.4;n+=128)instance.process([[new Float32Array(128).fill(0.5)]]);
    assert.equal(bytes.byteLength,frameBytes);
    assert.equal(new Int16Array(bytes)[0],16384);
  }
});
test('UI requests microphone only by action after acceptance, aborts immediately on hangup',async()=>{
  let data={role:'driver',call:{state:'idle'}},seen,signal;
  const id=randomUUID();
  const ctl=watchContact({id:B,role:'driver',tab:randomUUID(),render:x=>{seen=x;},
    request:async(_,args)=>args.command?.action==='hangup'?{role:'driver',call:{state:'idle'}}:data,
    voice:async o=>{assert.equal(await o.check(),true);signal=o.signal;}});
  try{
    await ctl.first;
    await ctl.connect();
    assert.equal(signal,undefined);
    data={role:'driver',call:{state:'accepted',id}};
    await ctl.update();
    assert.equal(signal,undefined);
    await ctl.connect();
    assert.equal(seen.phase,'on');
    const ending=ctl.update({action:'hangup',callId:id});
    assert.equal(signal.aborted,true);
    await ending;
    assert.equal(seen.phase,'off');
  }finally{ctl.dispose();}
});
test('late reads never undo a successful command or reopen chat after disposal',async()=>{
  let finish,seen;
  const ctl=watchContact({id:B,role:'driver',tab:randomUUID(),render:x=>{seen=x;},
    request:async(_,args)=>args.command?{role:'driver',call:{state:'off'},chat:false}:
      new Promise(r=>{finish=r;})});
  try{
    await ctl.update(ack);
    finish({role:'driver',call:{state:'off'},chat:true});
    await ctl.first;
    assert.equal(seen.data.chat,false);
    ctl.dispose();
    await ctl.update();
    assert.equal(seen.data.chat,false);
  }finally{ctl.dispose();}
});
test('permission failure and tab disposal release the audio resources',async()=>{
  let closes=0,stops=0,access=0;
  const code=source('frontend/src/utils/bookingVoice.js')
    .replace(/^import captureUrl .*$/m,"const captureUrl='local';")
    .replace('export async function startVoice','async function startVoice');
  const fake={window:{isSecureContext:true},setTimeout,clearTimeout,
    AudioContext:class{
      resume(){} audioWorklet={addModule(){}};
      createMediaStreamSource(){return {connect(){},disconnect(){}};}
      async close(){closes++;}
    },AudioWorkletNode:class{port={};disconnect(){}},
    navigator:{mediaDevices:{getUserMedia:async()=>{
      access++;
      return {getTracks:()=>[{stop(){stops++;}}],getAudioTracks:()=>[]};
    }}}};
  const start=runInNewContext(code+'\nstartVoice',fake);
  const c=new AbortController();
  await assert.rejects(start({signal:c.signal,check:async()=>false}));
  assert.equal(access,0);
  await start({signal:c.signal,check:async()=>true});
  c.abort();
  assert.equal(access,1);assert.equal(stops,1);assert.equal(closes,2);
});
test('route registration preserves account guards, write origin checks, no-store and raw frame limits',async()=>{
  const url=new URL('../backend/src/routes/bookingContact.routes.js',import.meta.url).href;
  const original={...process.env};
  const routes=[];
  const router={get:(...handlers)=>routes.push(handlers),post:(...handlers)=>routes.push(handlers)};
  const tag='__routes_'+randomUUID().replaceAll('-','');
  const receive=()=>{};
  globalThis[tag]={
    express:{raw:opts=>{assert.equal(opts.limit,frameBytes);assert.equal(opts.inflate,false);return receive;}},
    mongoose:{connection:{name:'wh_test_routes'}},
    'express-rate-limit':()=>()=>{},
  };
  const hooks=registerHooks({resolve(path,ctx,next){
    if(ctx.parentURL===url){
      if(path.endsWith('bookingContact.service.js'))return {shortCircuit:true,
        url:'data:text/javascript,export function contactRequest(){} export function contactAudio(){} export function incomingCall(){}'};
      if(Object.hasOwn(globalThis[tag],path))return {shortCircuit:true,
        url:'data:text/javascript,export default globalThis.'+tag+'['+JSON.stringify(path)+']'};
    }
    return next(path,ctx);
  }});
  const env={NODE_ENV:'development',CHARGING_AUTH_TEST_KEY:'a'.repeat(64),BOOKING_API_TEST_ENABLED:'true',
    CHARGING_API_TEST_ENABLED:'true',BOOKING_CONTACT_TEST_ENABLED:'true',CORS_ORIGINS:'http://localhost:5173'};
  try{
    Object.assign(process.env,env);delete process.env.WATTHOOD_ENV;
    const {mountBookingContact}=await import(url);
    const gate=()=>{},account=[()=>{},()=>{},()=>{}];
    mountBookingContact(router,gate,account);
    assert.equal(routes.length,4);
    assert.equal(routes[3][0],'/calls/incoming');
    for(const [path,first,guard,...other] of routes){
      assert.ok(path==='/:id/contact'||path==='/:id/contact/audio'||path==='/calls/incoming');
      assert.equal(first,gate);
      assert.deepEqual(other.slice(0,3),account);
      let headers,passes=0;
      const next=err=>{assert.equal(err,undefined);passes++;};
      guard({socket:{remoteAddress:'127.0.0.1'},query:{}},{set:v=>{headers=v;}},next);
      assert.equal(passes,1);
      assert.match(headers['Cache-Control'],/no-store/);
    }
    for(const route of routes.slice(1,3)){
      const trusted=route[6];
      const res={status:n=>({json:()=>n})};
      assert.equal(trusted({get:()=>undefined},res,()=>0),403);
      let count=0;trusted({get:()=>env.CORS_ORIGINS},res,()=>count++);assert.equal(count,1);
    }
    assert.equal(routes[2].at(-2),receive);
    await assert.rejects(routes[2].at(-1)({is:()=>true,body:Buffer.alloc(2)},{}));
    await assert.rejects(routes[1].at(-1)({is:()=>false},{}));
  }finally{
    hooks.deregister();delete globalThis[tag];
    for(const k of [...Object.keys(env),'WATTHOOD_ENV']){
      if(Object.hasOwn(original,k))process.env[k]=original[k];else delete process.env[k];
    }
  }
});
test('the UI aborts capture and hides stale chat when contact access is lost',async()=>{
  let denied=false,view,sig;
  const accepted={role:'host',call:{state:'accepted',id:randomUUID()}};
  const ctl=watchContact({id:B,role:'host',tab:randomUUID(),render:x=>{view=x;},
    request:async()=>{if(denied)throw Error();return accepted;},
    voice:async({signal})=>{sig=signal;}});
  try{
    await ctl.first;await ctl.connect();
    denied=true;
    await ctl.update();
    assert.equal(sig.aborted,true);
    assert.equal(view.data,null);
    assert.equal(view.phase,'off');
  }finally{ctl.dispose();}
});
