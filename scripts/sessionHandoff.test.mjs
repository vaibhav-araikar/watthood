import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { parseReservation,rateMatches } from '../backend/src/utils/bookingReservation.js';
import { planLifecycle } from '../backend/src/utils/bookingLifecycle.js';
import { planCheckIn } from '../backend/src/utils/chargingCheckIn.js';
import { issueChargingChallenge,evaluateChargingChallenge } from '../backend/src/utils/chargingAuthorization.js';
import { recoveryHints } from '../backend/src/utils/chargingRecovery.js';
import { publicSession } from '../backend/src/utils/chargingApi.js';
import { stoppedMeter } from '../backend/src/utils/chargingReadout.js';
import { completionAmounts } from '../backend/src/utils/chargingCompletion.js';
import { publicBooking } from '../backend/src/utils/bookingApi.js';
import { requestBody } from '../frontend/src/utils/bookingReview.js';
import { driverPage } from '../frontend/src/utils/bookingJourney.js';
import { parseDeskPage,createHostDesk } from '../frontend/src/utils/hostDesk.js';
import { hostActionArgs } from '../frontend/src/utils/hostBookings.js';
import { validHostToken } from '../frontend/src/utils/hostCharging.js';
import { createChargingFlow } from '../frontend/src/utils/chargingFlow.js';
import { snapshot,instruction } from '../frontend/src/utils/chargingView.js';
import { sessionReceipt } from '../frontend/src/utils/sessionReceipt.js';
import { sessionSequence,slotTimes,nextStep,tokenInput } from '../frontend/src/utils/sessionHandoff.js';
import { bookingSessionFixture } from './bookingSessionFixture.mjs';

const [bookingId,driverId,ownerId,hostId,vehicleId,chargerId,sessionId,first,last] =
  'b1234acde'.split('').map(c=>c.repeat(24));
const rate={pricePerKWhPaise:850,powerKW:7.4};
const start=Date.UTC(2027,0,1,10);
const at=s=>new Date(start+s*1000);
const iso=s=>at(s).toISOString();
const row={id:bookingId,chargerId,connector:'type2',...rate,revision:0,status:'requested',
  startsAt:iso(0),endsAt:iso(3600),responseDeadline:iso(-1200),currency:'INR'};
function request(){
  return requestBody({chargerId,charger:{...rate,connectorTypes:['type2']},vehicle:{id:vehicleId,plugs:['type2']},
    connector:'type2',available:{enabled:true,slots:[iso(0),iso(1800)]},start:iso(0),count:2},
    'sample-reservation-360',+at(-3600));
}

test('one web request passes server booking, acceptance, check-in, authorization, meter and receipt rules',()=>{
  const input=parseReservation(request());
  assert.ok(rateMatches(rate,input));assert.ok(!rateMatches({...rate,powerKW:22},input));
  const booking={_id:bookingId,driverId,hostId,vehicleId,chargerId:input.chargerId,connector:input.connector,
    startsAt:input.startsAt,endsAt:input.endsAt,...rate,currency:'INR',responseDeadline:at(-1200),revision:0,status:'requested'};
  const page=()=>JSON.parse(JSON.stringify({bookings:[publicBooking(booking)],nextCursor:null}));
  const candidate=parseDeskPage(page(),'requested').bookings[0];
  const action=hostActionArgs(candidate,'accept',+at(-3000));
  const decision=planLifecycle(booking,action.action,'host',at(-3000));
  booking.status=decision.status;booking.revision++;
  assert.equal(driverPage(page(),'confirmed').bookings[0].id,bookingId);
  const account={accountStatus:'active',emailVerifiedAt:at(-7200)};
  const context={booking,driver:{...account,_id:driverId,role:'driver'},
    owner:{...account,_id:ownerId,role:'verified_host'},host:{_id:hostId,status:'approved',userId:ownerId},
    charger:{_id:chargerId,hostId,status:'approved',archivedAt:null,availabilityStatus:'available',
      acceptScheduledBookings:true,locationVerified:true,locationVerifiedAt:at(-7200),locationConfirmedAt:at(-7200),
      confirmsSafeAccess:true,location:{type:'Point',coordinates:[79,21]},connectorTypes:['type2']},
    vehicle:{_id:vehicleId,userId:driverId,archivedAt:null,connectorTypes:['type2']}};
  const readings=[];
  let charging=null,authorization=null;
  const read=(role,n)=>{
    const hints=recoveryHints({charging,booking,role,authorization,eligible:true,readings,now:+at(n)});
    const raw={...hints,role,booking:publicBooking(booking),session:charging?publicSession(charging):null,
      meter:stoppedMeter(charging,booking,ownerId,readings,at(n))};
    return snapshot(JSON.parse(JSON.stringify(raw)),role,bookingId);
  };
  const check=instruction(read('driver',0),'checkIn');
  assert.throws(()=>planCheckIn({...context,now:at(-1)},check,driverId),{status:409});
  const plan=planCheckIn({...context,now:at(0)},check,driverId);
  charging={...plan.document,_id:sessionId,revision:0};
  assert.equal(instruction(read('driver',1),'issue').sessionId,sessionId);
  charging.status='awaiting_authorization';charging.revision++;
  const key=randomBytes(32),binding={sessionId,hostId,driverId,revision:charging.revision};
  const issued=issueChargingChallenge(binding,key,+at(1));
  authorization={...issued.record,sessionRevision:charging.revision,issues:1};
  const entry=tokenInput(issued.token.toUpperCase().match(/.{8}/g).join(' '));
  const args=instruction(read('host',2),'verifyAuthorization',{token:entry},+at(2));
  const verified=evaluateChargingChallenge(authorization,binding,key,args.token,+at(2));
  assert.ok(verified.accepted);authorization=verified.record;
  assert.equal(evaluateChargingChallenge(authorization,binding,key,args.token,+at(3)).accepted,false);
  const evidence={sessionId,chargerId,submittedBy:ownerId};
  const add=(kind,id,n,reading)=>{
    const sent=instruction(read('host',n),'submitReading',{kind,reading,file:{size:24,type:'image/png'}});
    const rec={...evidence,_id:id,recordedAt:at(n),readingType:kind,readingWh:sent.readingWh,
      evidenceId:'proof-'+kind,verificationStatus:'pending',source:'manual'};
    readings.push(rec);if(kind==='final')charging.revision++;
    const pending=read('driver',n+1);
    assert.equal(instruction(pending,'evidence').readingId,id);
    assert.throws(()=>instruction(pending,'verify',{accepted:true}));
    Object.assign(rec,{verifiedBy:driverId,verificationStatus:'verified',verifiedAt:at(n+2)});
    charging.revision++;
    return rec;
  };
  const initial=add('initial',first,5,'1450.200');
  charging.initialReadingId=first;charging.status='ready_to_start';
  assert.equal(instruction(read('host',9),'start').revision,charging.revision);
  charging.startedAt=at(10);charging.status=booking.status='in_progress';charging.revision++;booking.revision++;
  assert.equal(instruction(read('driver',3500),'stop').sessionId,sessionId);
  charging.endedAt=at(3500);charging.status='awaiting_final_verification';charging.revision++;
  const final=add('final',last,3502,'1456.450');charging.finalReadingId=last;
  assert.equal(instruction(read('host',3505),'complete').revision,charging.revision);
  assert.equal(sessionReceipt(read('driver',3505),bookingId),null);
  const amounts=completionAmounts({charging,initial,latest:initial,final,hostUserId:ownerId,now:at(3506),
    initialEvidence:{...evidence,_id:initial.evidenceId},finalEvidence:{...evidence,_id:final.evidenceId}});
  Object.assign(charging,amounts);charging.status=booking.status='completed';charging.revision++;booking.revision++;
  const receipt=role=>sessionReceipt(read(role,3507),bookingId).text;
  assert.equal(receipt('driver'),receipt('host'));assert.match(receipt('driver'),/₹53.13/);
  assert.equal(amounts.platformFeePaise,null);
});

function localSession(){
  const next=Date.now()+3600000;
  return bookingSessionFixture({...request(),startsAt:new Date(next).toISOString(),
    endsAt:new Date(next+3600000).toISOString()});
}
function paired(){
  const trip=localSession(), models={};
  for(const role of ['driver','host']){
    const view=models[role]={};
    view.flow=createChargingFlow({bookingId,role,render:x=>Object.assign(view,x),
      request:(op,args)=>trip.charging(role,op,args)});
    view.read=async()=>{await view.flow.refresh();assert.equal(view.phase,'ready');};
    view.use=async(op,args)=>{await view.flow.run(view.data,op,args);assert.equal(view.phase,'ready',op);};
  }
  return {...models,trip};
}
for(const [stopper,finisher] of [['driver','host'],['host','driver']]){
  test(stopper+' stops and '+finisher+' completes the same synthetic reservation across two UI controllers',async()=>{
    const pair=paired(),{driver:d,host:h,trip:t}=pair;
    await d.read();assert.ok(d.data.closed);
    t.booking('host','hostAction',{id:bookingId,revision:0,action:'accept'});
    await d.read();assert.deepEqual(d.data.actions,[]);
    t.arrive();await d.read();await d.use('checkIn');await d.use('issue');
    const token=d.data.secret.token;d.flow.conceal();
    await h.read();await h.use('verifyAuthorization',{token});
    const upload=async(kind,reading)=>{
      const file=new Blob(['generated '+kind],{type:'image/png'});
      await h.use('submitReading',{kind,reading,file});
      await d.read();await d.use('evidence');assert.ok(!d.data.photo.loaded);
      assert.equal(await d.data.photo.blob.text(),'generated '+kind);
      d.flow.photoReady(d.data.photo.blob,true);
      await d.use('verify',{accepted:true});await h.read();
    };
    await upload('initial','1450.200');await h.use('start');await d.read();
    await pair[stopper].use('stop');await h.read();await upload('final','1456.450');
    await pair[finisher].use('complete');await d.read();await h.read();
    const text=sessionReceipt(d.data,bookingId).text;
    assert.equal(text,sessionReceipt(h.data,bookingId).text);
    assert.ok(!text.includes(token));assert.match(text,/6.250 kWh/);
    assert.equal(t.booking('driver','bookingDetails',bookingId).status,'completed');
    for(const model of [d,h])model.flow.close();
  });
}
for(const action of ['reject','cancel']){
  test('closed '+action+' cannot reach charging, location or receipt',async()=>{
    const t=localSession();
    if(action==='cancel')t.booking('driver','cancel',{id:bookingId,revision:0});
    else t.booking('host','hostAction',{id:bookingId,action,revision:0});
    assert.throws(()=>t.arrive());
    assert.throws(()=>t.booking('driver','location',bookingId));
    await assert.rejects(t.charging('driver','checkIn',{bookingId,revision:1}));
    for(const role of ['host','driver']){
      const data=snapshot(await t.charging(role,'recovery',bookingId),role,bookingId);
      assert.ok(data.closed);assert.equal(sessionReceipt(data,bookingId),null);
    }
  });
}
test('host shortcut only follows confirmed approval and clears with the list',async()=>{
  const f=localSession();let view;
  const desk=createHostDesk((op,args)=>f.booking('host',op,args),x=>{view=x;});
  await desk.load();desk.review(bookingId,'accept');await desk.confirm(view.review);
  assert.equal(view.acceptedId,bookingId);assert.equal(view.rows.length,0);
  await desk.load('confirmed');assert.equal(view.acceptedId,null);assert.equal(view.rows[0].id,bookingId);
  desk.suspend();assert.equal(view.rows.length,0);desk.close();
});
const stage={session:{id:sessionId,revision:7,status:'in_progress',...rate}};
for(const patch of [{id:driverId},{revision:6},{status:'ready_to_start',revision:8},{powerKW:22},{pricePerKWhPaise:900}]){
  test('reject stale or mismatched '+Object.keys(patch)[0]+' on handoff',()=>{
    const seq=sessionSequence();seq.read(stage);
    assert.throws(()=>seq.read({session:{...stage.session,...patch}}));
  });
}
test('late progress after successful stop never restores stop',()=>{
  const seq=sessionSequence();seq.read(stage);seq.saved('stop',{revision:8});
  assert.throws(()=>seq.read(stage));assert.throws(()=>seq.read({session:null}));
  seq.read({session:{...stage.session,revision:8,status:'awaiting_final_verification'}});
});
test('closed session cannot be reopened by a delayed read',()=>{
  const seq=sessionSequence();seq.read(stage);seq.read({closed:true});assert.throws(()=>seq.read(stage));
});
test('check-in result binds further reads to the assigned session',()=>{
  const seq=sessionSequence();seq.saved('checkIn',{id:sessionId,revision:0});
  assert.throws(()=>seq.read({session:null}));assert.throws(()=>seq.read({session:{...stage.session,id:driverId}}));
});
test('typed groups and uppercase become a canonical token without accepting extra characters',()=>{
  assert.ok(validHostToken(tokenInput('ABCD0123 '.repeat(8))));
  for(const s of ['a'.repeat(63),'b'.repeat(65),'g'.repeat(64),'@'+'c'.repeat(64)])assert.ok(!validHostToken(tokenInput(s)));
});
test('slot guidance does not create actions or render private fields',()=>{
  const slot=slotTimes({...row,address:'private'});assert.match(slot.label,/IST/);
  assert.doesNotMatch(slot.label,/private/);assert.equal(slotTimes({...row,endsAt:iso(0)}),null);
  const state={booking:{status:'confirmed'},actions:[],session:null,slot};
  assert.match(nextStep(state,false,+at(-1)),/start time/);
  assert.match(nextStep(state,true,+at(1)),/driver checks in/);
  assert.match(nextStep(state,false,+at(3600)),/ended/);
  assert.deepEqual(state.actions,[]);assert.equal(nextStep({closed:true},true),null);
});
test('a closed booking cannot re-enable check-in, even after a stale accepted response',()=>{
  const seq=sessionSequence();seq.read({closed:true,booking:{status:'cancelled'}});
  assert.throws(()=>seq.read({session:null,booking:{status:'confirmed'}}));
});

test('consumed authorization cannot be offered again at the same revision',()=>{
  const seq=sessionSequence();
  const view={session:{...stage.session,status:'awaiting_authorization'},
    authorization:{state:'active'},actions:['verify_authorization']};
  seq.read(view);seq.saved('verifyAuthorization',{revision:7});
  assert.throws(()=>seq.read(view));
  seq.read({...view,actions:['submit_initial'],authorization:{state:'consumed'}});
});
