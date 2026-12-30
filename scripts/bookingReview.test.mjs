import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {dayWindow,indiaDate,SLOT_MS} from "../frontend/src/utils/driverBooking.js";
import {isId,bookingCharger,choices,days,durationLabel,availableCount,readSlots,estimate,requestBody,receipt,submissionOutcome,MIN_LEAD}
  from "../frontend/src/utils/bookingReview.js";
import {estimateElectricity} from "../backend/src/utils/bookingAvailability.js";
import {parseReservation,rateMatches,sameReservation} from "../backend/src/utils/bookingReservation.js";
import {bookingApiEnabled} from "../backend/src/utils/bookingApi.js";

const id = c=>c.repeat(24);
const now = Date.parse("2027-01-01T04:15:00.000Z");
const iso = n=>new Date(now+MIN_LEAD+n*SLOT_MS).toISOString();
const range = dayWindow(indiaDate(now),now);
const rate = {pricePerKWhPaise:851,powerKW:7.4};
const raw = {_id:id("a"),city:"Mumbai",chargingType:"ac",connectorTypes:["type2"],...rate,availabilityStatus:"available",
  currency:"INR",approximateLocation:{latitude:19.02,longitude:72.87},address:"private",phone:"private"};
const charger = bookingCharger(raw._id,raw);
const cars = [{id:id("b"),connectorTypes:["type2"],nickname:"EV"},{id:id("c"),connectorTypes:["type1"],isDefault:true}];
const {vehicles} = choices(cars,charger);
const slots = [iso(0),iso(1),iso(3)];
const data = {rate,slotMinutes:30,availabilityIsAdvisory:true,bookingEnabled:true,slots,estimatePerSlot:estimateElectricity(7.4,851,30)};
const available = readSlots(data,range,charger,now);
const input = {chargerId:raw._id,vehicle:vehicles[0],connector:"type2",charger,available,start:slots[0],count:2};
const key = "example_request_key_0001";
const body = requestBody(input,key,now);
const response = {id:id("e"),status:"requested",startsAt:body.startsAt,endsAt:body.endsAt,estimate:estimateElectricity(7.4,851,60),replayed:false};

test("only safe display fields cross the charger review boundary",()=>{
  assert.deepEqual(Object.keys(charger).sort(),["chargingType","city","connectorTypes","powerKW","pricePerKWhPaise"]);
  assert.throws(()=>bookingCharger(id("c"),raw));
  assert.throws(()=>bookingCharger(raw._id,{...raw,city:"Mumbai 12345"}));
});
test("incompatible default does not override the only compatible vehicle",()=>{
  assert.equal(choices(cars,charger).initial,id("b"));
  assert.deepEqual(vehicles.map(v=>v.plugs),[["type2"],[]]);
});
test("multiple compatible cars without a default require a choice",()=>{
  const both=[cars[0],{...cars[0],id:id("d")}];
  assert.equal(choices(both,charger).initial,"");
  assert.equal(choices([...both,{...cars[0],id:id("e"),isDefault:true}],charger).initial,id("e"));
  assert.equal(choices([],charger).initial,"");
});
test("reject malformed or duplicate vehicles",()=>{
  for(const bad of [null,{},[cars[0],cars[0]],[{id:"bad"}]]) assert.throws(()=>choices(bad,charger));
});
test("calendar omits past days and days without a bookable half-hour",()=>{
  const late=Date.parse("2027-01-01T23:22:00+05:30");
  assert.equal(days(late)[0],"2027-01-02");
  assert.equal(days(late).at(-1),"2027-01-08");
  assert.equal(days(Date.parse("2027-01-02T00:02:00+05:30")).at(-1),"2027-01-08");
});
test("duration stops before held or closed slots",()=>{
  assert.deepEqual(slots.map(x=>availableCount(slots,x)),[2,1,1]);
  assert.equal(availableCount(slots,iso(2)),0);
  assert.equal(availableCount(Array.from({length:21},(_,i)=>iso(i)),iso(0)),16);
  assert.deepEqual([1,2,3,16].map(durationLabel),["30 min","1 hr","1 hr 30 min","8 hr"]);
});
test("electricity estimate agrees with server rounding for every duration",()=>{
  for (const kw of [0.1,3.3,7.4,11,22,500]) for (const p of [1,99,851,9999,10000]) for (let i=1;i<=16;i++) {
    const result=estimate({powerKW:kw,pricePerKWhPaise:p},i);
    const expected=estimateElectricity(kw,p,i*30);
    assert.equal(result.energyKWh,expected.energyKWh);
    assert.equal(result.electricityPaise,expected.electricityPaise);
  }
});
test("a disabled or malformed gate cannot enable the button",()=>{
  const off=readSlots({...data,bookingEnabled:false},range,charger,now);
  assert.equal(off.enabled,false);
  assert.throws(()=>requestBody({...input,available:off},key,now));
  for(const bookingEnabled of ["false",1,{},undefined])assert.throws(()=>readSlots({...data,bookingEnabled},range,charger,now));
});
test("ignore slots expiring during the read and recheck at submit",()=>{
  assert.deepEqual(readSlots(data,range,charger,now+1).slots,slots.slice(1));
  assert.throws(()=>requestBody(input,key,now+1));
  assert.deepEqual(readSlots({...data,slots:[]},range,charger,now).slots,[]);
});
test("invalid, duplicate and out-of-window timestamps fail closed",()=>{
  for(const list of [[iso(-1)],[range.endsAt],[iso(2),iso(1)],[iso(0),iso(0)],["x"],[iso(1).replace(".000","")],
    [new Date(Date.parse(iso(0))+1).toISOString()],null])
    assert.throws(()=>readSlots({...data,slots:list},range,charger,now));
});
test("reject mismatched power, price and estimate",()=>{
  for(const change of [{pricePerKWhPaise:852},{powerKW:7.5}])
    assert.throws(()=>readSlots({...data,rate:{...rate,...change}},range,charger,now),{code:"RATE_CHANGED"});
  for(const change of [{energyKWh:0},{electricityPaise:0},{currency:"USD"},{totalPaise:1}])
    assert.throws(()=>readSlots({...data,estimatePerSlot:{...data.estimatePerSlot,...change}},range,charger,now));
});
test("client request passes the actual reservation parser and preserves its retry key",()=>{
  assert.equal(parseReservation(body).idempotencyKey,key);
  assert.deepEqual(parseReservation(body).reviewed,rate);
  assert.ok(Object.isFrozen(body) && Object.isFrozen(body.reviewed));
  assert.throws(()=>requestBody({...input,count:3},key,now));
  assert.throws(()=>requestBody({...input,vehicle:vehicles[1]},key,now));
  assert.throws(()=>requestBody(input,"bad",now));
});
test("rate guard accepts only the two bounded numeric fields",()=>{
  for(const reviewed of [null,false,{},[rate],{...rate,fee:1},{...rate,pricePerKWhPaise:"851"},{...rate,pricePerKWhPaise:0},
    {...rate,pricePerKWhPaise:10001},{...rate,powerKW:0},{...rate,powerKW:NaN},{...rate,powerKW:501}])
    assert.throws(()=>parseReservation({...body,reviewed}),{status:400});
  assert.throws(()=>parseReservation({...body,price:0}),{status:400});
});
test("legacy requests stay valid and replay checks the stored price",()=>{
  const {reviewed,...legacy} = body;
  const snapshot={...parseReservation(legacy),...rate};
  assert.ok(rateMatches(snapshot,parseReservation(legacy)));
  assert.ok(sameReservation(snapshot,parseReservation(body)));
  for(const change of [{powerKW:22},{pricePerKWhPaise:850}]) {
    const updated={...snapshot,...change};
    assert.ok(!sameReservation(updated,parseReservation(body)));
    assert.ok(!rateMatches(updated,parseReservation(body)));
  }
});
test("receipt does not display an unrelated or malformed booking",()=>{
  assert.equal(receipt(response,body).status,"requested");
  assert.equal(receipt({...response,status:"cancelled",replayed:true},body).status,"cancelled");
  for(const change of [{id:"x"},{status:"unknown"},{status:"confirmed"},{endsAt:iso(3)},{startsAt:iso(1)},
    {estimate:{...response.estimate,electricityPaise:999}},{replayed:undefined}])
    assert.throws(()=>receipt({...response,...change},body));
});
test("an unknown outcome cannot silently create a different request",()=>{
  for (const status of [0,409,429,500,503,undefined]) assert.equal(submissionOutcome({response:{status}}),"unresolved");
  assert.equal(submissionOutcome({response:{status:412}}),"changed");
  assert.equal(submissionOutcome({response:{status:400}}),"recheck");
});
test("review does not enable production or ordinary databases",()=>{
  const env = {NODE_ENV:"production",BOOKING_API_TEST_ENABLED:"true"};
  assert.equal(bookingApiEnabled(env,"wh_test_only"),false);
  assert.equal(bookingApiEnabled({...env,NODE_ENV:"development"},"ordinary"),false);
});

// Exercise the real transaction callback with an in-memory model for each dependency.
test("only the known occupied slot response allows choosing a new time on conflict",()=>{
  assert.equal(submissionOutcome({response:{status:409,data:{code:"SLOT_UNAVAILABLE"}}}),"taken");
  assert.equal(submissionOutcome({response:{status:409,data:{code:"UNKNOWN"}}}),"unresolved");
});
test("a changed rate rejects before slot creation, a retry returns the original without a second write", async()=>{
  const driver=id("1"),host=id("2"),owner=id("3"),uid=id("4"),slot=id("5");
  const auth={scope:"account",userId:driver,sessionId:uid};
  const active={accountStatus:"active",emailVerifiedAt:new Date()};
  const records={
    user:{[driver]:{...active,_id:driver,role:"driver"},[owner]:{...active,_id:owner,role:"verified_host"}},
    host:{[host]:{_id:host,userId:owner,status:"approved"}},
    vehicle:{[body.vehicleId]:{_id:body.vehicleId,archivedAt:null,userId:driver,connectorTypes:["type2"]}},
    charger:{[body.chargerId]:{...rate,_id:body.chargerId,hostId:host,status:"approved",archivedAt:null,
      availabilityStatus:"available",acceptScheduledBookings:true,locationVerified:true,locationVerifiedAt:new Date(),
      locationConfirmedAt:new Date(),confirmsSafeAccess:true,location:{type:"Point",coordinates:[72,19]},connectorTypes:["type2"],
      configuration:{timeZone:"Asia/Kolkata",operatingHours:Array.from({length:7},(_,i)=>({day:i+1,opensAt:"00:00",closesAt:"24:00"}))}}},
  };
  const doc=val=>({session(){return this},lean:async()=>val});
  const tally={created:0,slots:0,events:0};
  let prior,occupied=false;
  const models={};
  for(const kind of ["user","host","charger","vehicle","authSession","booking","bookingSlot"])
    models[kind]={updateOne:async()=>({modifiedCount:1}),findById:k=>doc(records[kind][k])};
  Object.assign(models.booking,{
    collection:{indexes:async()=>[{unique:true,key:{driverId:1,idempotencyKey:1},partialFilterExpression:{idempotencyKey:{$type:"string"}}}]},
    findOne:()=>doc(prior),create:async([row])=>{tally.created++;prior={...row,_id:slot,status:"requested"};return [prior]},
  });
  Object.assign(models.bookingSlot,{
    collection:{indexes:async()=>[{unique:true,key:{chargerId:1,startsAt:1}}]},
    exists:()=>({session:async()=>occupied}),insertMany:async rows=>{tally.slots+=rows.length},
  });
  models.mongoose={connection:{transaction:async f=>f({})},isObjectIdOrHexString:isId};
  models.notify=()=>{tally.events++};
  globalThis.__wh356=models;
  const hooks=registerHooks({resolve(spec,ctx,next){
    if (!ctx.parentURL?.endsWith("/bookingReservation.service.js")) return next(spec,ctx);
    const match=spec.match(/models\/([a-zA-Z]+)\.model\.js$/);
    const name=match?.[1] || (spec==="mongoose"?"mongoose":null);
    const src=name ? "export default globalThis.__wh356."+name :
      spec.endsWith("/bookingNotification.service.js") ? "export const enqueueBookingNotification=globalThis.__wh356.notify" : "";
    if (!src) return next(spec,ctx);
    return {url:"data:text/javascript,"+encodeURIComponent(src),shortCircuit:true};
  }});
  try {
    const {reserveBooking} = await import("../backend/src/services/bookingReservation.service.js");
    const at=Math.ceil(Date.now()/SLOT_MS)*SLOT_MS+2*SLOT_MS;
    const next={...body,startsAt:new Date(at).toISOString(),endsAt:new Date(at+2*SLOT_MS).toISOString()};
    const ch=records.charger[next.chargerId];
    for (const change of [{powerKW:11},{pricePerKWhPaise:800}]) {
      Object.assign(ch,rate,change);
      await assert.rejects(reserveBooking(auth,next),{status:412});
      assert.deepEqual(tally,{created:0,slots:0,events:0});
    }
    Object.assign(ch,rate);
    occupied=true;
    await assert.rejects(reserveBooking(auth,next),{status:409,code:"SLOT_UNAVAILABLE"});
    assert.deepEqual(tally,{created:0,slots:0,events:0});
    occupied=false;
    const first=await reserveBooking(auth,next);
    ch.pricePerKWhPaise++;
    assert.equal(first.replayed,false);
    const replay=await reserveBooking(auth,next);
    assert.equal(replay.replayed,true);
    assert.equal(replay.id,first.id);
    await assert.rejects(reserveBooking(auth,{...next,reviewed:{...rate,powerKW:15}}),{status:409});
    assert.deepEqual(tally,{created:1,slots:2,events:1});
  } finally { hooks.deregister(); delete globalThis.__wh356; }
});
