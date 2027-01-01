import {test} from "node:test";
import assert from "node:assert/strict";
import { comparisonOptions, changeSide, compareEnergy, energyExamples } from "../frontend/src/utils/chargerCompare.js";
import { ranked } from "../frontend/src/utils/nearby.js";

const first = Object.freeze({
  _id:"a".repeat(24),city:"Mumbai",pricePerKWhPaise:850,currency:"INR",availabilityStatus:"available",
  approximateLocation:{latitude:19.01,longitude:72.88},distanceBandKm:2,powerKW:7.4,chargingType:"ac",
  connectorTypes:["type2","type1"],
});
const second = {...first,_id:"b".repeat(24),pricePerKWhPaise:600,powerKW:22,distanceBandKm:3};
const third = {...first,_id:"c".repeat(24),pricePerKWhPaise:875,powerKW:60,chargingType:"dc",connectorTypes:["ccs2"]};
const pair = Object.freeze([first._id,second._id]);
const rows = Object.freeze([first,second,third]);
const options = comparisonOptions(rows,"km");
test("only display fields and the public listing key survive projection",()=>{
  const [option]=comparisonOptions([{...first,address:"private",host:{phone:"private"},vehicleId:"private",
    apiKey:"private",location:{coordinates:[72.8845,19.0193]},photo:"private"}],"km");
  assert.deepEqual(option,{id:first._id,city:"Mumbai",rate:"₹8.50/kWh",paise:850,distance:"Within ~2 km",
    power:"7.4 kW AC",plugs:"Type 2 · Type 1"});
});
test("miles and the zero band preserve approximate distance",()=>{
  const [a,b]=comparisonOptions([first,{...second,distanceBandKm:0}],"mi");
  assert.equal(a.distance,"Within ~1.2 mi");
  assert.equal(b.distance,"Same approximate area");
});
test("different sites with identical city names stay distinct",()=>{
  assert.equal(options[0].city,options[1].city);
  assert.notEqual(options[0].id,options[1].id);
  assert.equal(options[2].plugs,"CCS 2");
  assert.equal(options[2].power,"60 kW DC");
});
for(const [kWh,amountA,amountB,gap] of [
  [5,"42.50","30.00","12.50"],[10,"85.00","60.00","25.00"],
  [20,"170.00","120.00","50.00"],[40,"340.00","240.00","100.00"],
]) test(kWh+" kWh uses the same energy on each side",()=>{
  const result=compareEnergy(options,pair,kWh);
  assert.deepEqual(result.totals,["₹"+amountA,"₹"+amountB]);
  assert.equal(result.lower,"B");
  assert.equal(result.summary,"B costs ₹"+gap+" less for "+kWh+" kWh");
});
test("reversing sides preserves the price difference",()=>{
  assert.equal(compareEnergy(options,[...pair].reverse(),10).summary,"A costs ₹25.00 less for 10 kWh");
});
test("equal prices have no winning side",()=>{
  const result=compareEnergy(comparisonOptions([first,{...second,pricePerKWhPaise:850}]),pair,20);
  assert.equal(result.lower,null);
  assert.equal(result.summary,"Same electricity cost for 20 kWh");
});
test("integer paise keep a one paisa rate difference exact",()=>{
  const result=compareEnergy(comparisonOptions([first,{...second,pricePerKWhPaise:851}]),pair,5);
  assert.deepEqual(result.totals,["₹42.50","₹42.55"]);
  assert.equal(result.summary,"A costs ₹0.05 less for 5 kWh");
});
test("low and high allowed rates",()=>{
  const result=compareEnergy(comparisonOptions([{...first,pricePerKWhPaise:1},{...second,pricePerKWhPaise:10000}]),pair,40);
  assert.deepEqual(result.totals,["₹0.40","₹4,000.00"]);
});
test("invalid energy examples cannot produce a number",()=>{
  assert.deepEqual(energyExamples,[5,10,20,40]);
  for(const value of [null,0,1.5,-1,41,Infinity,NaN,"10",true,{}])assert.equal(compareEnergy(options,pair,value),null);
});
test("missing or duplicate selections never auto-substitute a different charger",()=>{
  for(const input of [null,"",[],[first._id], [first._id,first._id],[first._id,"unknown"],[...pair,third._id]])
    assert.equal(compareEnergy(options,input,10),null);
  assert.equal(compareEnergy(options.slice(1),pair,10),null);
});
test("costs use current rows rather than previous prices",()=>{
  const changed=comparisonOptions([first,{...second,pricePerKWhPaise:950}],"km");
  assert.equal(compareEnergy(changed,pair,10).summary,"A costs ₹10.00 less for 10 kWh");
  assert.equal(compareEnergy(options,pair,10).lower,"B");
});
test("a changed sort leaves active sides in place",()=>{
  for(const order of ["distance","price","power"]){
    const sorted=comparisonOptions(ranked(rows,order),"km");
    assert.deepEqual(compareEnergy(sorted,pair,10).sides.map(o=>o.id),pair);
  }
  assert.deepEqual(rows.map(r=>r._id),[...pair,third._id]);
});
test("switch one side without mutating the previous pair",()=>{
  assert.deepEqual(changeSide(options,pair,1,third._id),[first._id,third._id]);
  assert.deepEqual(changeSide(options,pair,0,third._id),[third._id,second._id]);
  assert.equal(compareEnergy(options,changeSide(options,pair,1,third._id),10).summary,"A costs ₹2.50 less for 10 kWh");
});
test("duplicate, unknown and invalid choices leave the pair untouched",()=>{
  for(const [side,value] of [[0,second._id],[1,first._id],[0,"other"],[-1,third._id],["1",third._id]])
    assert.equal(changeSide(options,pair,side,value),pair);
});
test("invalid rates never reach the calculation",()=>{
  for(const paise of [0,1.1,"600",null,10001,NaN,Infinity])
    assert.equal(compareEnergy([{...options[0],paise},options[1]],pair,5),null);
});
for(const [name,changes] of [
  ["foreign currency",{currency:"USD"}],["removed",{availabilityStatus:"offline"}],
  ["non-public coordinates",{approximateLocation:{latitude:19.015,longitude:72.88}}],
  ["duplicate",{_id:first._id}],["contact-like city",{city:"Mumbai 123456"}],
  ["invented plug",{connectorTypes:["private"]}],["unknown rate",{pricePerKWhPaise:null}],
])test("reject "+name+" in comparison results",()=>{
  assert.throws(()=>comparisonOptions([first,{...second,...changes}],"km"),/Invalid/);
});
