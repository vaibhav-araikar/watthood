import {test} from "node:test";
import assert from "node:assert/strict";
import {sameTabClick, searchSettings, settingsLabel} from "../frontend/src/utils/searchResume.js";
import {chooseRadius, editRadius, savedSearch} from "../frontend/src/utils/discoveryRadius.js";
import {defaultFilters, searchParams} from "../frontend/src/utils/discovery.js";
import {plugHint} from "../frontend/src/utils/vehiclePlugs.js";

const saved = (searchRadiusKm=10, distanceUnit="km") =>
  savedSearch({charging:{searchRadiusKm, distanceUnit}});
const changed = (draft, patch={}) => ({...draft,filters:{...draft.filters,...patch}});
const active = changed(chooseRadius(saved(20,"mi"),30),{
  connector:"type2",chargingType:"ac",minPowerKW:"7.4",maxPrice:"8.50",
});
const read = draft => searchSettings(draft,"price");
const wire = draft => searchParams({lat:19,lng:72},draft.filters);

for (const km of [5,10,20,30,50]) test("preset "+km+" km keeps exact distance through a miles return",()=>{
  const before=chooseRadius(saved(10,"mi"),km);
  const after=read(before).draft;
  assert.equal(after.radiusText,before.radiusText);
  assert.equal(after.preferredKm,10);
  assert.equal(wire(after).radiusKm,km);
});
for (const [unit,value] of [["km","7.25"],["mi","4.75"],["mi","0.6"],["mi","31.1"]]) {
  test("custom "+value+" "+unit+" does not drift on repeat visits",()=>{
    const initial=editRadius(saved(10,unit),value);
    let draft=initial;
    for(let n=0;n<8;n++)draft=read(draft).draft;
    assert.equal(draft.radiusText,value);
    assert.deepEqual(wire(draft),wire(initial));
  });
}
test("all rate, power, plug and speed filters reach the same query",()=>{
  assert.deepEqual(wire(read(active).draft),wire(active));
  assert.deepEqual(read(active),{draft:active,order:"price"});
  assert.equal(settingsLabel(active,"price"),"18.6 mi · Type 2 · AC · 7.4 kW minimum · Up to ₹8.50/kWh · Lowest price");
});
test("minimum price keeps exact paise and power stays numeric",()=>{
  const {draft}=read(changed(active,{maxPrice:".01",minPowerKW:"7.40"}));
  assert.equal(draft.filters.maxPrice,"0.01");
  assert.equal(draft.filters.minPowerKW,"7.4");
  assert.equal(wire(draft).maxPricePaise,1);
});
test("settings summary handles defaults without empty separators",()=>{
  assert.equal(settingsLabel(saved(),"distance"),"10 km · Nearest");
  assert.equal(settingsLabel(saved(20,"mi"),"power"),"12.4 mi · Most power");
});
test("return does not put anything new into booking route state",()=>{
  const before=plugHint("type2");
  read(active);
  assert.deepEqual(plugHint("type2"),{chargerPlug:"type2"});
  assert.deepEqual(before,plugHint("type2"));
  assert.equal(plugHint(""),null);
});
test("drop account, GPS, place, query, station, booking and vehicle data",()=>{
  const extra={coords:{lat:19,lng:72},address:"private",userId:"private",vehicleId:"private",
    chargers:[{price:1}],stationId:"private",locationLabel:"private",selected:"private",
    query:"private",booking:"private",returnTo:"private",order:"private"};
  const noisy=Object.freeze({...active,...extra,filters:Object.freeze({...active.filters,...extra})});
  assert.deepEqual(read(noisy),{draft:active,order:"price"});
  assert.notEqual(read(noisy).draft.filters,noisy.filters);
  assert.deepEqual(Object.keys(read(noisy).draft.filters).sort(),Object.keys(defaultFilters).sort());
});
test("a changed or malformed display label cannot carry a location",()=>{
  for(const radiusText of ["private location","20,72","7.4","NaN",""]) {
    assert.deepEqual(read({...active,radiusText}).draft,active);
  }
});
test("unknown sort and preferences are rejected",()=>{
  for(const value of ["__proto__","constructor","href",["price"],null])assert.equal(searchSettings(active,value),null);
  for(const invalid of [null,{}, {...active,unit:"m"}, {...active,preferredKm:12}, {...active,filters:null}])
    assert.equal(read(invalid),null);
});
for(const [field,value] of [
  ["radiusKm","51"],["radiusKm",""],["connector","private"],["connector",["type2"]],
  ["chargingType","both"],["minPowerKW","501"],["maxPrice","0.001"],["maxPrice","1e1"],
])test("invalid "+field+" "+String(value)+" is discarded",()=>{
  assert.equal(read(changed(active,{[field]:value})),null);
});
test("missing or inherited filters are not restored",()=>{
  assert.equal(read({...active,filters:Object.create(active.filters)}),null);
  assert.equal(read({...active,filters:{connector:"type1"}}),null);
});
test("remember only an unmodified same-tab activation",()=>{
  assert.ok(sameTabClick({button:0}));
  for(const value of [{button:1},{button:2},{altKey:true},{shiftKey:true},{ctrlKey:true},{metaKey:true},{defaultPrevented:true}])
    assert.equal(sameTabClick({button:0,...value}),false);
});
