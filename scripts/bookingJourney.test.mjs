import assert from 'node:assert/strict';
import test from 'node:test';
import { BOOKING_STATUSES } from '../frontend/src/utils/bookingHistory.js';
import { filterStatus,filterSuffix,driverPage,driverHistory,driverReservation } from '../frontend/src/utils/bookingJourney.js';
import { sessionReceipt } from '../frontend/src/utils/sessionReceipt.js';
import { snapshot } from '../frontend/src/utils/chargingView.js';
import { chargingFixture } from './chargingFixture.mjs';

const id = 'b'.repeat(24);
const start = Date.UTC(2026,11,31,9,0);
const time = delta => new Date(start+delta).toISOString();
const sample = (status='confirmed') => ({
  id,status,chargerId:'a'.repeat(24),connector:'type2',startsAt:time(0),endsAt:time(3600000),
  responseDeadline:time(-1800000),revision:3,pricePerKWhPaise:850,currency:'INR',powerKW:7.4,
  phone:'do-not-share',address:'do-not-share',host:{ email:'do-not-share' },
});
const page = (row=sample(),nextCursor=null) => ({ bookings:[row], nextCursor });
const cancelled = { id,status:'cancelled',revision:4 };
const place = { address:{addressLine1:'Example gate',city:'Mumbai',state:'Maharashtra',postalCode:'400001',country:'India'},
  location:{type:'Point',coordinates:[72,19]} };
function lab(list=false,status='') {
  const calls = [];
  let state, now = start-3600000;
  const request = (op,args,signal) => new Promise((resolve,reject) => calls.push({op,args,signal,resolve,reject}));
  const model = (list ? driverHistory : driverReservation)({id,status,request,clock:()=>now,render:next=>{state=next;}});
  return { model, calls, view:()=>state, at:n=>{now=n;},last:()=>calls.at(-1),
    async ready(row=sample()) {
      const pending = model.load();
      calls.at(-1).resolve(list?page(row,'next'):row);
      await pending;
      return state.row;
    } };
}

test('each known status survives the round trip as a single safe query',()=>{
  for(const s of Object.keys(BOOKING_STATUSES))assert.equal(filterSuffix(s),'?status='+s);
  for(const s of ['?status=requested','confirmed&phone=x','toString','__proto__','completed#secret',{},['confirmed'],null]){
    assert.equal(filterSuffix(s),'');assert.equal(filterStatus(s),'');
  }
});
test('booking card omits private fields, unrecognized connectors and full charger ids',()=>{
  const result=driverPage(page({...sample(),connector:'do-not-share'}),'confirmed');
  assert.equal(result.bookings[0].chargerRef,'AAAAAAAA');
  assert.equal(result.bookings[0].connector,'');
  assert.doesNotMatch(JSON.stringify(result),/do-not-share|aaaaaaaaaaaaaaaaaaaaaaaa/);
});
for(const [key,value] of [['id',[id]],['status',['confirmed']],['currency','USD'],['endsAt',[time(99)]]]){
  test('history rejects invalid '+key,()=>assert.throws(()=>driverPage(page({...sample(),[key]:value}))));
}
test('history rejects a mismatched status, duplicate rows and empty intermediate page',()=>{
  assert.throws(()=>driverPage(page(),'cancelled'));
  assert.throws(()=>driverPage({bookings:[sample(),sample()],nextCursor:null}));
  assert.throws(()=>driverPage({bookings:[],nextCursor:'next'}));
});
test('driver query is scoped and double taps do not overlap pages',async()=>{
  const l=lab(true,'confirmed');
  await l.ready();
  assert.deepEqual(l.calls[0].args,{as:'driver',status:'confirmed',limit:20});
  const next=l.model.more();await l.model.more();
  assert.equal(l.calls.length,2);assert.equal(l.last().args.cursor,'next');
  l.last().resolve(page({...sample(),id:'d'.repeat(24)}));
  await next;
  assert.equal(l.view().rows.length,2);assert.equal(l.view().more,false);
});
test('a repeated cursor cycle stops while preserving visible rows',async()=>{
  const l=lab(true);await l.ready();
  for(const cursor of ['third','next']){
    const p=l.model.more();l.last().resolve(page(sample(),cursor));await p;
  }
  assert.match(l.view().error,/retry/i);assert.equal(l.view().rows.length,1);
});
test('retry after failure requests the same cursor, revoked access clears prior pages',async()=>{
  const l=lab(true);await l.ready();
  for(const status of [500,403]){
    const p=l.model.more();assert.equal(l.last().args.cursor,'next');
    l.last().reject({response:{status}});await p;
    assert.equal(l.view().rows.length,status===403?0:1);
  }
  assert.equal(l.view().more,false);
});
test('hide clears rows and return requests page one, ignoring the older response',async()=>{
  const l=lab(true);await l.ready();
  const old=l.model.more(), job=l.last();l.model.hide();
  assert.equal(job.signal.aborted,true);assert.deepEqual(l.view().rows,[]);
  await l.ready(sample('completed'));assert.equal(l.last().args.cursor,undefined);
  job.resolve(page(sample('confirmed')));await old;
  assert.equal(l.view().rows[0].status,'completed');
});
test('changing the history filter discards a late page',async()=>{
  const l=lab(true);const p=l.model.load();l.model.close();l.last().resolve(page());await p;
  assert.ok(l.last().signal.aborted);assert.deepEqual(l.view().rows,[]);
});
test('wrong booking id cannot start a details request',()=>{
  assert.throws(()=>driverReservation({id:'../path'}));
});
test('review only sends after confirmation and uses the displayed revision exactly once',async()=>{
  const l=lab(), row=await l.ready();
  await l.model.cancel(row);l.model.review(row);l.model.dismiss(row);await l.model.cancel(row);
  assert.equal(l.calls.length,1);
  l.model.review(row);const pending=l.model.cancel(row);
  await l.model.cancel(row);await l.model.load();
  assert.equal(l.calls.length,2);assert.equal(l.last().op,'cancel');
  assert.deepEqual(l.last().args,{id,revision:3});
  l.last().resolve(cancelled);await pending;
  assert.equal(l.view().row.status,'cancelled');assert.ok(l.view().notice);
  assert.equal(l.calls.length,2);
  l.model.review(row);await l.model.cancel(row);assert.equal(l.calls.length,2);
});
test('refresh invalidates an older intent even at the same revision',async()=>{
  const l=lab(), old=await l.ready();l.model.review(old);
  const row=await l.ready();l.model.review(row);await l.model.cancel(old);
  assert.equal(l.calls.length,2);
});
for(const [status,delta] of [['confirmed',0],['requested',-1800000]]){
  test('cannot confirm at '+status+' deadline',async()=>{
    const l=lab(), row=await l.ready(sample(status));l.model.review(row);l.at(start+delta);
    await l.model.cancel(row);assert.equal(l.calls.length,1);assert.match(l.view().error,/window/);
  });
}
for(const status of ['completed','cancelled','rejected','expired','in_progress','no_show']){
  test('cannot request cancellation from '+status,async()=>{
    const l=lab(), row=await l.ready(sample(status));l.model.review(row);await l.model.cancel(row);
    assert.equal(l.calls.length,1);
  });
}
for(const key of ['id','revision','status']){
  test('mismatched cancellation '+key+' never shows success or auto-retries',async()=>{
    const l=lab(), row=await l.ready();l.model.review(row);
    const p=l.model.cancel(row);l.last().resolve({...cancelled,[key]:null});await p;
    assert.match(l.view().error,/could not be confirmed/);assert.equal(l.view().row,undefined);
    await l.model.cancel(row);assert.equal(l.calls.length,2);
  });
}
test('conflict requires a fresh read, and tab changes do not replay cancel',async()=>{
  const l=lab(), row=await l.ready();l.model.review(row);
  const p=l.model.cancel(row);l.model.hide();await l.model.load();
  assert.equal(l.last().signal.aborted,false);assert.equal(l.view().busy,'cancel');
  l.last().reject({response:{status:409}});await p;
  assert.match(l.view().error,/Booking changed/);await l.ready(sample('expired'));
  assert.equal(l.calls.filter(c=>c.op==='cancel').length,1);
});
test('a stale read after a confirmed cancellation cannot reopen the slot',async()=>{
  const l=lab(),row=await l.ready();l.model.review(row);
  const p=l.model.cancel(row);l.model.hide();l.last().resolve(cancelled);await p;
  await l.ready();assert.ok(l.view().error);assert.equal(l.view().row,undefined);
  await l.ready({...sample('cancelled'),revision:4});assert.equal(l.view().row.status,'cancelled');
});
test('a confirmed driver has to reveal deliberately, review clears the address',async()=>{
  const l=lab(),row=await l.ready();assert.equal(l.calls.length,1);
  const p=l.model.reveal(row);l.last().resolve(place);await p;
  assert.match(l.view().location.address,/Example gate/);
  l.model.review(row);assert.equal(l.view().location,undefined);await l.model.reveal(row);assert.equal(l.calls.length,2);
});
test('an expired reveal cannot appear on a returned tab',async()=>{
  const l=lab(),row=await l.ready();const p=l.model.reveal(row);const old=l.last();
  l.model.hide();await l.ready(sample('cancelled'));old.resolve(place);await p;
  assert.equal(old.signal.aborted,true);assert.equal(l.view().location,undefined);
  assert.equal(l.view().row.status,'cancelled');
});
test('a late reveal is hidden at the end of the scheduled window',async()=>{
  const l=lab(),row=await l.ready();const p=l.model.reveal(row);
  l.at(start+3600000);l.last().resolve(place);await p;
  assert.equal(l.view().location,undefined);
});
const complete = (role='driver') => snapshot(chargingFixture('done').get(role),role,id);
for(const role of ['driver','host']){
  test(role+' receives the same verified numbers, no identities or address',()=>{
    const data=complete(role);
    data.user='do-not-share';data.session.phone='do-not-share';data.booking.address='do-not-share';
    const output=sessionReceipt(data,id);
    assert.equal(output.filename,'WattHood-BBBBBBBB.txt');
    for(const s of ['6.250 kWh','₹53.13','₹8.50/kWh','01:00:00','IST','payment confirmation','tax invoice'])assert.ok(output.text.includes(s));
    assert.doesNotMatch(output.text,/do-not-share|b{24}|c{24}/i);
  });
}
for(const stage of ['running','stopped','review','final']){
  test('receipt stays hidden at '+stage,()=>{
    const data=snapshot(chargingFixture(stage).get('driver'),'driver',id);
    assert.equal(sessionReceipt(data,id),null);
  });
}
for (const [key,change] of Object.entries({
  booking:d=>d.booking.id='a'.repeat(24), status:d=>d.booking.status='cancelled',
  dispute:d=>d.session.status='disputed',pending:d=>d.pendingReading={},
  final:d=>d.summary.final=false,meter:d=>d.summary.latest++,rate:d=>d.session.pricePerKWhPaise++,
  energy:d=>d.session.energyConsumedWh++,subtotal:d=>d.session.electricityCostPaise++,
  duration:d=>d.summary.seconds++,date:d=>d.session.endedAt='invalid',
}))test('no receipt for altered '+key,()=>{
  const data=complete();change(data);assert.equal(sessionReceipt(data,id),null);
});
