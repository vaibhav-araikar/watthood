import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick, setTimeout as pause } from "node:timers/promises";
import { choices } from "../frontend/src/utils/bookingReview.js";
import { defaultFilters, searchParams } from "../frontend/src/utils/discovery.js";
import { parseDiscoveryQuery, buildDiscoveryPipeline } from "../backend/src/utils/discovery.js";
import {
  vehiclePlugs, canBookPlug, matchesFilter, readVehiclePlugs, plugHint, requestedPlug, initialChoice,
} from "../frontend/src/utils/vehiclePlugs.js";

const a = {id:"a".repeat(24), connectorTypes:["type2","ccs2"], isDefault:true, nickname:"Hidden example"};
const b = {id:"b".repeat(24), connectorTypes:["type2","type1","other"]};
const c = {id:"c".repeat(24), connectorTypes:["type1"]};
const charger = {connectorTypes:["type1","type2","ccs2"]};
const start = (rows, code, site=charger) => initialChoice(choices(rows,site), requestedPlug(plugHint(code)));
const blank = {id:"",connector:""};

test("an empty garage is distinct from an unsupported connector", () => {
  assert.deepEqual(vehiclePlugs([]), {empty:true,primary:[],additional:[]});
  assert.deepEqual(vehiclePlugs([{...c,connectorTypes:["other"]}]), {empty:false,primary:[],additional:[]});
});
test("default plugs come first and repeat plugs across EVs appear once", () => {
  const expected = {empty:false,primary:["type2","ccs2"],additional:["type1"]};
  assert.deepEqual(vehiclePlugs([b,a,c]), expected);
  assert.deepEqual(vehiclePlugs([a,c,b]), expected);
});
test("no default still permits choices without exposing vehicle details", () => {
  assert.deepEqual(vehiclePlugs([b,c]), {empty:false,primary:[],additional:["type1","type2"]});
});
for (const [name,rows] of [
  ["malformed response",{}],["duplicate vehicle",[a,{...a,isDefault:false}]],
  ["two defaults",[a,{...b,isDefault:true}]],["invalid id",[{...b,id:"secret"}]],
  ["removed EV",[a,{...b,archivedAt:"2026-01-01"}]],["invalid flag",[{...a,isDefault:"false"}]],
  ["invalid code",[a,{...c,connectorTypes:["toString"]}]],["missing plugs",[{...a,connectorTypes:[]}]],
  ["duplicate plugs",[{...a,connectorTypes:["type1","type1"]}]],
]) test("reject "+name+" without partial results", () => assert.throws(()=>vehiclePlugs(rows),/Invalid vehicle/));

test("search uses the public connector code and the existing location query only", () => {
  for (const connector of ["type1","type2","ccs1","ccs2","chademo","gbt_ac","gbt_dc","nacs"]) {
    const [code] = vehiclePlugs([{...a,connectorTypes:[connector]}]).primary;
    const params = searchParams({lat:19,lng:72},{...defaultFilters,connector:code});
    assert.deepEqual(Object.keys(params).sort(),["connector","lat","limit","lng","radiusKm"]);
    const parsed = parseDiscoveryQuery(Object.fromEntries(new URLSearchParams(params)));
    assert.equal(buildDiscoveryPipeline(parsed)[0].$geoNear.query.connectorTypes,connector);
  }
});
test("other stays searchable but does not offer booking", () => {
  const other = {connectorTypes:["other"]};
  assert.ok(matchesFilter([other],"other"));
  assert.equal(canBookPlug(other,""),false);
  assert.equal(canBookPlug(b,"other"),false);
  assert.equal(canBookPlug(b,""),true);
});
test("stale search rows cannot pass a requested plug check", () => {
  assert.ok(matchesFilter([a,b],"type2"));
  assert.ok(matchesFilter([],"type2"));
  assert.equal(matchesFilter([a,b,c],"type2"),false);
  assert.equal(canBookPlug(c,"type2"),false);
});
test("route state carries only the public code", () => {
  assert.deepEqual(plugHint("ccs2"),{chargerPlug:"ccs2"});
  for (const code of [a.id, "other", null, {}, ["type2"], "TYPE2", undefined]) {
    assert.equal(plugHint(code),null);
    assert.equal(requestedPlug({chargerPlug:code}),"");
  }
  assert.equal(requestedPlug(Object.create({chargerPlug:"type2"})),"");
  assert.equal(requestedPlug(null),"");
});
test("direct booking retains existing single and multiple plug rules", () => {
  assert.deepEqual(start([a,b],null),{id:a.id,connector:""});
  assert.deepEqual(start([c],""),{id:c.id,connector:"type1"});
});
test("matching default and exact plug are selected together", () => {
  assert.deepEqual(start([a,b],"type2"),{id:a.id,connector:"type2"});
  assert.deepEqual(start([a,b],"ccs2"),{id:a.id,connector:"ccs2"});
});
test("sole matching vehicle beats an unrelated default", () => {
  assert.deepEqual(start([a,b],"type1"),{id:b.id,connector:"type1"});
});
test("multiple possible vehicles require an explicit choice", () => {
  assert.deepEqual(start([a,b,c],"type1"),blank);
});
test("a removed vehicle or changed charger cannot silently select another plug", () => {
  assert.deepEqual(start([c],"type2"),blank);
  assert.deepEqual(start([a,b],"type2",{connectorTypes:["ccs2"]}),blank);
  assert.deepEqual(start([],"type2"),blank);
});
test("read projects only public plug codes, even on a delayed response",async()=>{
  const views=[];
  readVehiclePlugs(async()=>[a],v=>views.push(v));
  await tick();
  assert.deepEqual(views,[{status:"ready",empty:false,primary:["type2","ccs2"],additional:[]}]);
});
test("immediate dismissal skips the request entirely",async()=>{
  const entries=[];
  const close=readVehiclePlugs(()=>entries.push("read"),()=>entries.push("view"));
  close(); close();
  await tick();
  assert.deepEqual(entries,[]);
});
test("late resolution after dismissal cannot replace a newer result",async()=>{
  let finish,signal;
  const views=[];
  const close=readVehiclePlugs(s=>{signal=s;return new Promise(r=>{finish=r;});},v=>views.push(v));
  await tick();
  close();
  assert.ok(signal.aborted);
  readVehiclePlugs(async()=>[c],v=>views.push(v));
  await tick(); finish([a]); await tick();
  assert.deepEqual(views,[{status:"ready",empty:false,primary:[],additional:["type1"]}]);
});
test("bad data and failed reads are retryable without leaking messages",async()=>{
  const views=[];
  for (const load of [()=>{throw Error("private");},async()=>[null],async()=>[]]) {
    readVehiclePlugs(load,v=>views.push(v));
    await tick();
  }
  assert.deepEqual(views,[{status:"error"},{status:"error"},{status:"ready",empty:true,primary:[],additional:[]}]);
});
test("timeout aborts once and a later rejection is ignored",async()=>{
  let aborted=0;
  const views=[];
  readVehiclePlugs(s=>new Promise((_,reject)=>s.addEventListener("abort",()=>{
    aborted++; reject(Error("late"));
  })),v=>views.push(v),5);
  await pause(30);
  assert.equal(aborted,1);
  assert.deepEqual(views,[{status:"timeout"}]);
});
