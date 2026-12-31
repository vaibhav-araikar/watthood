import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { stoppedMeter } from '../backend/src/utils/chargingReadout.js';
import { calculateProgress } from '../backend/src/utils/chargingProgress.js';
import { recoveryHints } from '../backend/src/utils/chargingRecovery.js';
import { publicSession } from '../backend/src/utils/chargingApi.js';
import { createChargingFlow } from '../frontend/src/utils/chargingFlow.js';
import { energy, rupees, subtotal, elapsed, snapshot, withProgress, instruction, matchPhoto,
  checkReading, checkResponse } from '../frontend/src/utils/chargingView.js';

const b='a'.repeat(24), id='b'.repeat(24), first='c'.repeat(24), final='d'.repeat(24);
const now=Date.parse('2026-12-31T10:30:00Z');
const at=minutes=>new Date(now+minutes*60000);
const booking={_id:b,driverId:'driver',chargerId:'site',hostId:'host',status:'in_progress',powerKW:7.4,pricePerKWhPaise:850};
const session={...booking,_id:id,bookingId:b,revision:4,status:'awaiting_final_verification',
  checkedInAt:at(-74),startedAt:at(-70),endedAt:at(-10),initialReadingId:first,finalReadingId:final};
const meter=(kind,readingWh,offset,key)=>({_id:key,readingType:kind,readingWh,recordedAt:at(offset),verifiedAt:at(offset+1),
  source:'manual',submittedBy:'owner',verifiedBy:'driver',verificationStatus:'verified',sessionId:id,chargerId:'site'});
const readings=[meter('initial',1450200,-72,first),meter('intermediate',1452300,-40,'e'.repeat(24)),
  meter('final',1456450,-9,final)];
const values={initialWh:1450200,latestWh:1452300,finalWh:1456450};
const totals={energyConsumedWh:6250,electricityCostPaise:5313};
const end=(s=session, rows=readings, book=booking)=>stoppedMeter(s,book,'owner',rows,at(0));
function response(role='driver',status='awaiting_final_verification',patch={},rows=readings,authorization=null) {
  const charging=status?{...session,status,...patch}:null;
  const book={...booking,status:status==='completed'?'completed':
    ['in_progress','awaiting_final_verification','disputed'].includes(status)?'in_progress':'confirmed'};
  const hints=recoveryHints({charging,booking:book,role,eligible:true,readings:rows,authorization,now});
  const raw={role,booking:{id:b,revision:2,status:book.status},session:charging?publicSession(charging):null,...hints};
  if (['awaiting_final_verification','completed'].includes(status)) raw.meter=end(charging,rows,book);
  return JSON.parse(JSON.stringify(raw));
}
const pending=(revision=4)=>response('driver','awaiting_final_verification',{finalReadingId:null,revision},
  [...readings.slice(0,2),{...readings[2],verificationStatus:'pending'}]);
const live=role=>response(role,'in_progress',{finalReadingId:null,endedAt:null},readings.slice(0,2));
const progress={id,status:'in_progress',revision:4,powerKW:7.4,pricePerKWhPaise:850,
  initialReadingWh:1450200,latestReadingWh:1452300,energyWh:2100,electricityCostPaise:1785,durationSeconds:4200};
const picture=()=>{const bytes=Buffer.from('synthetic image bytes');return {blob:new Blob([bytes],{type:'image/png'}),
  digest:createHash('sha256').update(bytes).digest('hex'),readingWh:1456450};};
const harness=(role,...replies)=>{
  const h={calls:[]};
  h.flow=createChargingFlow({role,bookingId:b,render:v=>{h.view=v;},clock:()=>now,request:(op,args,signal)=>{
    h.calls.push({op,args,signal});
    if(!replies.length) throw Error('Unexpected request');
    const next=replies.shift();
    if(next instanceof Error) throw next;
    return next;
  }});
  return h;
};
test('post-stop readout is independent of query ordering and contains only integer readings',()=>{
  assert.deepEqual(end(session,[...readings].reverse()),values);
  for(const status of ['cancelled','disputed','in_progress','checked_in'])assert.equal(end({...session,status}),null);
});
test('pending and disputed readings never become billable totals',()=>{
  for(const verificationStatus of ['pending','disputed']){
    const rows=readings.map((r,i)=>i===2?{...r,verificationStatus}:r);
    assert.throws(()=>end(session,rows));
    assert.deepEqual(end({...session,finalReadingId:null},rows),{...values,finalWh:null});
  }
});
test('reject wrong participants, unsupported sources and mismatched session references',()=>{
  for(const bad of [{sessionId:'other'},{chargerId:'other'},{submittedBy:'other'},{verifiedBy:'owner'},
    {source:'automatic'},{recordedAt:at(-12)},{verifiedAt:at(1)},{readingWh:1450000},{readingWh:2450000}]){
    assert.throws(()=>end(session,[...readings.slice(0,2),{...readings[2],...bad}]));
  }
  assert.throws(()=>end(session,[...readings,readings[0]]));
  assert.throws(()=>end(session,readings,{...booking,pricePerKWhPaise:700}));
  assert.throws(()=>end(session,readings,{...booking,driverId:'another'}));
});
test('completed totals must match both the linked meters and the booked rate',()=>{
  const finished={...session,status:'completed',...totals},book={...booking,status:'completed'};
  assert.deepEqual(end(finished,readings,book),values);
  for(const bad of [{energyConsumedWh:6251},{electricityCostPaise:5312},{finalReadingId:null}]){
    assert.throws(()=>end({...finished,...bad},readings,book));
  }
});
test('paise match server including zero, half-paise, varying rates and overflow',()=>{
  for(const rate of [1,85,850,1999,10000])for(const wh of [0,1,499,500,501,6250,10000000001]){
    assert.equal(subtotal(wh,rate),calculateProgress(0,wh,at(-70),at(-10),rate).electricityCostPaise);
  }
  for(const invalid of [[-1,1],[0.25,850],[500,0],[20,10001],[Number.MAX_SAFE_INTEGER,10000]]) assert.throws(()=>subtotal(...invalid));
  assert.equal(energy(0),'0.000 kWh');assert.equal(energy(6250),'6.250 kWh');assert.equal(rupees(5313),'₹53.13');
  assert.equal(energy(Number.MAX_SAFE_INTEGER),'9007199254740.991 kWh');
  assert.equal(elapsed(62),'1 min');assert.equal(elapsed(3700),'1 hr 1 min');
});
for(const role of ['driver','host']){
  test(role+' sees only verified live meter delta and current price',()=>{
    const v=snapshot(live(role),role,b);
    assert.equal(withProgress(v,progress).summary.cost,1785);
    for(const bad of [{id:first},{revision:3},{powerKW:1},{pricePerKWhPaise:900},{latestReadingWh:0},{energyWh:2200},
      {electricityCostPaise:1900},{durationSeconds:-1}])assert.throws(()=>withProgress(v,{...progress,...bad}));
  });
  test(role+' checks the final subtotal before completion and cannot complete twice',()=>{
    const v=snapshot(response(role),role,b);
    assert.equal(v.summary.cost,5313);
    assert.deepEqual(instruction(v,'complete'),{sessionId:id,revision:4});
    const done=response(role,'completed',totals);
    assert.throws(()=>instruction(snapshot(done,role,b),'complete'));
    done.session.electricityCostPaise++;
    assert.throws(()=>snapshot(done,role,b));
  });
  test(role+' cannot act on a cancelled or mismatched booking',()=>{
    const data=live(role);
    assert.throws(()=>snapshot(data,role,first));
    assert.throws(()=>snapshot(data,role==='driver'?'host':'driver',b));
    data.booking.status='cancelled';
    assert.deepEqual(snapshot(data,role,b).actions,[]);
  });
}
test('driver alone can check in and host alone can start',()=>{
  assert.deepEqual(instruction(snapshot(response('driver',null),'driver',b),'checkIn'),{bookingId:b,revision:2});
  assert.throws(()=>instruction(snapshot(response('host',null),'host',b),'checkIn'));
  const host=snapshot(response('host','ready_to_start'),'host',b);
  assert.deepEqual(instruction(host,'start'),{sessionId:id,revision:4});
  const driver=response('driver','ready_to_start');driver.actions=['start','stop','complete','issue_authorization'];
  assert.deepEqual(snapshot(driver,'driver',b).actions,[]);
});
test('host validates token expiry and keeps evidence submission separate',()=>{
  const a={sessionRevision:4,attempts:0,issues:1,consumedAt:null,expiresAt:now+1000};
  const token='e'.repeat(64);
  const host=snapshot(response('host','awaiting_authorization',{},[],a),'host',b);
  assert.equal(instruction(host,'verifyAuthorization',{token},now).token,token);
  assert.throws(()=>instruction(host,'verifyAuthorization',{token},now+1000));
  assert.throws(()=>instruction(host,'submitReading',{kind:'initial'}));
});
test('a pending final reading cannot be counted or confirmed before the photo is visible',()=>{
  const data=pending();data.actions.push('complete');
  const v=snapshot(data,'driver',b);
  assert.equal(v.summary.cost,1785);
  assert.throws(()=>instruction(v,'complete'));
  assert.throws(()=>instruction(v,'verify',{accepted:true}));
  v.photo={id:final,revision:4,digest:'f'.repeat(64),loaded:false};
  assert.throws(()=>instruction(v,'verify',{accepted:true}));
  v.photo.loaded=true;
  assert.equal(instruction(v,'verify',{accepted:false}).accepted,false);
  v.photo.revision=3;
  assert.throws(()=>instruction(v,'verify',{accepted:true}));
});
test('host sends only the reviewed cumulative kWh and matching photo type',()=>{
  const state=snapshot(response('host','awaiting_final_verification',{finalReadingId:null},readings.slice(0,2)),'host',b);
  const file=picture().blob;
  const input={kind:'final',reading:'1456.450',file};
  assert.equal(instruction(state,'submitReading',input).readingWh,1456450);
  for(const value of ['-1','1.2345','1e2','1452.299'])assert.throws(()=>checkReading(state,value));
  for(const bad of [{kind:'initial'},{file:null},{file:{type:'image/png',size:2097153}}]){
    assert.throws(()=>instruction(state,'submitReading',{...input,...bad}));
  }
});
test('evidence digest, reading value and MIME type must match',async()=>{
  const r=pending().pendingReading, p=picture();
  await matchPhoto(p,r);
  for(const bad of [{readingWh:0},{digest:'a'.repeat(64)},{blob:new Blob(['other'],{type:'image/png'})},
    {blob:new Blob(['other'],{type:'image/jpeg'})}])await assert.rejects(matchPhoto({...p,...bad},r));
});
test('a different session, stale revision or incorrect completion response is rejected',()=>{
  const v=snapshot(response(),'driver',b),args=instruction(v,'complete');
  const result={id,revision:5,status:'completed',...totals};
  checkResponse('complete',args,result,v);
  for(const bad of [{id:first},{revision:4},{electricityCostPaise:5500},{status:'in_progress'}]){
    assert.throws(()=>checkResponse('complete',args,{...result,...bad},v));
  }
});
test('initial reading and authorization follow server revision semantics',()=>{
  const args={revision:4,kind:'initial',readingId:first,accepted:false};
  checkResponse('submitReading',args,{revision:4,readingId:first,digest:'e'.repeat(64)});
  checkResponse('verify',args,{revision:4,readingId:first,verified:false});
  checkResponse('verifyAuthorization',args,{revision:4,authorized:true});
  assert.throws(()=>checkResponse('verify',args,{revision:5,readingId:first,verified:true}));
});
test('refresh supersedes stale reads and erases an old confirmation',async()=>{
  const late=Promise.withResolvers(),h=harness('host',late.promise,response('host'));
  const stale=h.flow.refresh();await h.flow.refresh();
  late.resolve(live('host'));await stale;
  assert.ok(h.calls[0].signal.aborted);
  const before=h.view.data;
  h.flow.suspend();assert.equal(h.view.data,null);
  await h.flow.run(before,'complete');
  assert.equal(h.calls.length,2);
});
test('returning with an in-flight stop never sends another stop',async()=>{
  const gate=Promise.withResolvers();
  const h=harness('driver',live('driver'),progress,gate.promise,pending(6));
  await h.flow.refresh();const before=h.view.data;
  const saving=h.flow.run(before,'stop');
  await h.flow.run(before,'stop');h.flow.suspend();await h.flow.resume();
  assert.equal(h.calls.length,3);
  gate.resolve({id,revision:5,status:'awaiting_final_verification'});await saving;
  assert.equal(h.calls.filter(x=>x.op==='stop').length,1);
  assert.equal(h.view.data.pendingReading.id,final);
});
test('verified result remains visible if the follow-up read fails',async()=>{
  const h=harness('host',response('host'),{id,status:'completed',revision:5,...totals},Error(),response('host','completed',{...totals,revision:5}));
  await h.flow.refresh();await h.flow.run(h.view.data,'complete');
  assert.equal(h.view.phase,'error');assert.match(h.view.notice,/completed/);
  await h.flow.refresh();
  assert.equal(h.view.data.summary.cost,5313);assert.equal(h.calls.filter(c=>c.op==='complete').length,1);
});
test('photo decode failure clears the action and pending bytes',async()=>{
  const h=harness('driver',pending(),picture());
  await h.flow.refresh();await h.flow.run(h.view.data,'evidence');
  assert.equal(h.view.data.photo.loaded,false);
  h.flow.photoReady(h.view.data.photo.blob,false);
  assert.equal(h.view.data,null);assert.equal(h.view.phase,'error');
});
test('hide discards the authorization and a late token cannot reappear',async()=>{
  const gate=Promise.withResolvers(),auth={sessionRevision:5,attempts:0,issues:1,consumedAt:null,expiresAt:now+60000};
  const h=harness('driver',response('driver','checked_in'),gate.promise,response('driver','awaiting_authorization',{revision:5},[],auth));
  await h.flow.refresh();
  const issue=h.flow.run(h.view.data,'issue');
  h.flow.suspend();await h.flow.resume();gate.resolve({token:'e'.repeat(64),expiresAt:auth.expiresAt,revision:5});await issue;
  assert.ok(!h.view.data.secret);
});
test('late evidence is discarded after the participant leaves',async()=>{
  const delayed=Promise.withResolvers(),h=harness('driver',pending(),delayed.promise);
  await h.flow.refresh();const before=h.view.data;
  const getting=h.flow.run(before,'evidence');h.flow.close();
  delayed.resolve(picture());await getting;
  assert.ok(h.calls.at(-1).signal.aborted);
  assert.equal(h.view.data,before);
});
