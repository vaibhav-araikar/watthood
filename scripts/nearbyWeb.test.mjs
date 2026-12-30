import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultFilters, searchParams, sameListing } from "../frontend/src/utils/discovery.js";
import { filterCount, locateOnce, nearbyList, ranked, requestError, searchPoint } from "../frontend/src/utils/nearby.js";

const example = (patch = {}) => ({
  _id: "a".repeat(24), city:"Mumbai", chargingType:"ac", powerKW:7.4, pricePerKWhPaise:850,
  distanceBandKm:2, approximateLocation:{ latitude:19.01, longitude:72.88 },
  connectorTypes:["type2"], currency:"INR", availabilityStatus:"available", ...patch,
});
const coords = { latitude:19.01239, longitude:72.87987 };
const second = example({_id:"b".repeat(24), powerKW:22, pricePerKWhPaise:750, distanceBandKm:3});

test("GPS uses a one-time neighbourhood point for a nearby query", () => {
  const query = searchParams(searchPoint(coords),defaultFilters);
  assert.equal(query.lat,"19.012000");
  assert.equal(query.lng,"72.880000");
  assert.equal(query.radiusKm,10);
});
test("zero and negative points work", () => {
  assert.deepEqual(searchPoint({latitude:0,longitude:-19.12371}),{lat:0,lng:-19.124});
});
test("invalid raw GPS is rejected before rounding", () => {
  for (const latitude of [90.00001,NaN,null,"19",Infinity]) assert.equal(searchPoint({...coords,latitude}),null);
  assert.equal(searchPoint({...coords,longitude:-180.00001}),null);
});
test("double completion gives one fix and no ongoing watcher", () => {
  const done=[];
  locateOnce({getCurrentPosition(ok,fail,options){
    done.push(options); ok({coords}); ok({coords}); fail();
  }},p=>done.push(p));
  assert.deepEqual(done,[{timeout:10000,maximumAge:0,enableHighAccuracy:false}, searchPoint(coords)]);
});
test("late fixes after manual selection are ignored", () => {
  let send; const calls=[];
  const stop=locateOnce({getCurrentPosition(resolve){send=resolve;}},p=>calls.push(p));
  stop(); send({coords});
  assert.deepEqual(calls,[]);
});
test("permission denial names the alternative", () => {
  const calls=[];
  locateOnce({getCurrentPosition(_,reject){reject({code:1});}},(...args)=>calls.push(args));
  assert.equal(calls[0][0],null); assert.match(calls[0][1],/permission.*place.*map/);
});
test("no provider and invalid provider responses recover", () => {
  for (const geo of [null,{}, {getCurrentPosition(cb){cb({coords:{}});}}, {getCurrentPosition(){throw Error();}}]) {
    const calls=[]; locateOnce(geo,(p)=>calls.push(p));
    assert.deepEqual(calls,[null]);
  }
});
test("stalled GPS recovers and ignores delayed callbacks", async () => {
  let send; const calls=[];
  await new Promise(resolve=>locateOnce({getCurrentPosition(cb){send=cb;}},p=>{calls.push(p);resolve();},2));
  send({coords}); assert.deepEqual(calls,[null]);
});
test("no paid search is needed to reorder a list", () => {
  const data=Object.freeze([example(),second]);
  assert.equal(ranked(data,"price")[0],second);
  assert.equal(ranked(data,"power")[0],second);
  assert.equal(ranked(data,"distance"),data);
  assert.equal(ranked(data,"unknown"),data);
});
test("tied prices preserve server order", () => {
  const data=[example(),{...second,pricePerKWhPaise:850}];
  assert.deepEqual(ranked(data,"price"),data);
});
test("active filter count tracks only changes from the defaults", () => {
  assert.equal(filterCount(defaultFilters),0);
  assert.equal(filterCount({...defaultFilters,radiusKm:"50",maxPrice:"10"}),2);
});
test("cards keep only public display fields", () => {
  const [card] = nearbyList([example({address:"private",phone:"private",location:{},host:{},approximateLocation:{latitude:19.01,longitude:72.88,extra:true}})]);
  assert.deepEqual(card,example()); assert.ok(sameListing(card,example()));
  assert.ok(!sameListing(card,example({pricePerKWhPaise:900})));
});
test("bad rows do not become booking links", () => {
  for (const changes of [
    {_id:"not-an-id"}, {powerKW:null}, {pricePerKWhPaise:0}, {currency:"USD"}, {city:"Block 123"},
    {city:{}}, {connectorTypes:null}, {connectorTypes:["__proto__"]}, {connectorTypes:["ccs2","ccs2"]},
    {distanceBandKm:-1},{distanceBandKm:1.5},{availabilityStatus:"maintenance"},
    {approximateLocation:{latitude:19.01432,longitude:72.88}},{approximateLocation:null}
  ]) assert.throws(()=>nearbyList([example(changes)]));
});
test("empty is valid but duplicate and oversized lists stop", () => {
  assert.deepEqual(nearbyList([]),[]);
  assert.throws(()=>nearbyList([example(),example()]));
  assert.throws(()=>nearbyList(null));
  const rows=Array.from({length:51},(_,i)=>example({_id:i.toString(16).padStart(24,"0")}));
  assert.equal(nearbyList(rows.slice(0,50)).length,50);
  assert.throws(()=>nearbyList(rows));
});
test("offline, session, verification and throttling errors stay distinct", () => {
  assert.match(requestError({},true),/offline/);
  assert.match(requestError({response:{status:401}}),/Sign in/);
  assert.match(requestError({response:{status:403}}),/verification/);
  assert.match(requestError({response:{status:429}}),/Too many/);
  assert.doesNotMatch(requestError(Error("private")),/private/);
});
