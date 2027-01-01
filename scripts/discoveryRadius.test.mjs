import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultFilters, searchParams } from "../frontend/src/utils/discovery.js";
import { filterCount } from "../frontend/src/utils/nearby.js";
import { parseDiscoveryQuery } from "../backend/src/utils/discovery.js";
import {
  chooseRadius, editRadius, listingDistance, radiusChoices, radiusError,
  radiusLabel, savedSearch, widerSearch,
} from "../frontend/src/utils/discoveryRadius.js";

const saved = (searchRadiusKm, distanceUnit) => savedSearch({charging:{ searchRadiusKm, distanceUnit }});
function wire(draft) {
  const params = searchParams({lat:19,lng:72}, draft.filters);
  assert.deepEqual(Object.keys(params).sort(), ["lat","limit","lng","radiusKm"]);
  return parseDiscoveryQuery(Object.fromEntries(new URLSearchParams(params))).radiusKm;
}

for (const [km, mi] of [[5,"3.1"], [10,"6.2"], [20,"12.4"], [30,"18.6"], [50,"31.1"]]) {
  for (const unit of ["km", "mi"]) test("saved " + km + " km in " + unit + " reaches the server unchanged", () => {
    const draft = saved(km, unit);
    assert.equal(draft.radiusText, unit === "km" ? String(km) : mi);
    assert.equal(wire(draft), km);
    assert.equal(filterCount(draft.filters, draft.preferredKm), 0);
    assert.equal(radiusLabel(km, unit), draft.radiusText + " " + unit);
  });
}
test("no settings uses existing defaults", () => {
  for (const value of [null, undefined, {}, {charging:null}]) {
    const draft = savedSearch(value);
    assert.deepEqual(draft.filters, defaultFilters);
    assert.equal(draft.unit, "km");
    assert.equal(wire(draft), 10);
  }
});
test("unsupported settings do not reach the query", () => {
  for (const v of [0,15,51,NaN,"20",{},[5],true]) {
    const draft = saved(v, "kilometers");
    assert.equal(draft.unit,"km");
    assert.equal(wire(draft),10);
  }
});
test("radius options follow the approved account list", () => {
  assert.deepEqual(radiusChoices,[5,10,20,30,50]);
  assert.ok(Object.isFrozen(radiusChoices));
});
test("a quick choice replaces the radius and retains other filters", () => {
  const draft = saved(5,"mi");
  draft.filters.connector = "ccs2";
  draft.filters.maxPrice = "7.25";
  const changed = chooseRadius(draft, 30);
  assert.equal(changed.filters.connector,"ccs2");
  assert.equal(changed.filters.maxPrice,"7.25");
  assert.equal(changed.radiusText,"18.6");
  assert.equal(filterCount(changed.filters, draft.preferredKm),3);
  assert.equal(draft.filters.radiusKm,"5");
  assert.equal(defaultFilters.connector,"");
});
test("reject out-of-range programmatic choices", () => {
  for (const km of [-1,0,51,"10",Infinity,null]) assert.throws(()=>chooseRadius(savedSearch(),km));
});
test("manual miles reach the backend in km", () => {
  const miles = saved(30, "mi");
  for (const [text,km] of [["5",8.04672],["1",1.609344],["2.5",4.02336],[".75",1.207008]]) {
    const custom = editRadius(miles,text);
    assert.equal(wire(custom),km);
    assert.equal(custom.radiusText,text);
  }
});
test("displayed mile endpoints stay inside server bounds", () => {
  const draft = saved(5,"mi");
  assert.equal(wire(editRadius(draft,"0.6")),1);
  assert.equal(wire(editRadius(draft,"31.1")),50);
  assert.match(radiusError("mi"),/31.1 mi/);
});
test("custom km stays in km and equivalent numbers count as default", () => {
  const draft = saved(20,"km");
  for (const text of ["1","12.625","50"]) assert.equal(wire(editRadius(draft,text)),Number(text));
  assert.equal(filterCount(editRadius(draft,"20.0").filters,20),0);
  assert.equal(radiusLabel(12.625,"km"),"12.625 km");
});
for (const unit of ["mi","km"]) test("invalid "+unit+" edits cannot reuse old radius", () => {
  const savedDraft = saved(20,unit);
  for (const raw of [null, undefined, "", " ", "0", "1e1", "0x10", "NaN", "-1", "2,5", "51", unit==="mi"?"31.2":"0.8"]) {
    const draft = editRadius(savedDraft,raw);
    assert.throws(()=>wire(draft));
    assert.equal(widerSearch(draft),null);
  }
});
test("wider search uses exact values with a hard maximum", () => {
  for (const [start, end] of [[5,10],[10,20],[20,40],[30,50]]) {
    const before = saved(start,"mi");
    assert.equal(wire(widerSearch(before)),end);
    assert.equal(wire(before),start);
  }
  assert.equal(widerSearch(saved(50,"mi")),null);
  assert.equal(widerSearch(saved(50,"km")),null);
});
test("mile expansion never suggests an identical label", () => {
  assert.equal(widerSearch(editRadius(saved(30,"mi"),"31.06")),null);
});
test("distance labels keep the public approximate band", () => {
  assert.equal(listingDistance(0,"mi"),"Same approximate area");
  assert.equal(listingDistance(2,"mi"),"Within ~1.2 mi");
  assert.equal(listingDistance(2,"km"),"Within ~2 km");
  for(const n of [null,-1,1.825,51,"5",NaN,{}]) assert.equal(listingDistance(n,"mi"),"Distance unavailable");
});
test("later account values and reset stay independent", () => {
  const prefs = {charging:{distanceUnit:"mi", searchRadiusKm:20}};
  const started = savedSearch(prefs);
  prefs.charging = {distanceUnit:"km",searchRadiusKm:5};
  const reset = savedSearch(prefs);
  assert.equal(wire(started),20);
  assert.equal(started.unit,"mi");
  assert.equal(wire(reset),5);
  assert.equal(reset.unit,"km");
  assert.equal(wire(savedSearch()),10);
});
