import test from "node:test";
import assert from "node:assert/strict";
import { parseDiscoveryQuery, buildDiscoveryPipeline, validateDiscoveryId, buildDiscoveryDetailsPipeline } from "../src/utils/discovery.js";
const base = { lat: "21.14", lng: "79.08" };
test("Discovery defaults and coordinate order", () => {
  const options = parseDiscoveryQuery(base);
  const geo = buildDiscoveryPipeline(options)[0].$geoNear;
  assert.deepEqual(geo.near.coordinates, [79.08, 21.14]);
  assert.equal(geo.maxDistance, 12000);
  assert.equal(geo.key, "location");
});
for (const query of [{lat:"91"},{lng:"181"},{radiusKm:"51"},{limit:"0"},{limit:"2.5"},{lat:["1","2"]},{connector:"invalid"},{chargingType:"bad"},{maxPricePaise:"1.5"},{lat:"NaN"},{unknown:"1"},{lat:{$gt:0}},{lat:""}]) {
  test(`Reject invalid discovery query ${JSON.stringify(query)}`, () => assert.throws(() => parseDiscoveryQuery({...base,...query}), {status:400}));
}
test("Discovery excludes unavailable chargers and inactive owners before limit", () => {
  const pipeline = buildDiscoveryPipeline(parseDiscoveryQuery({...base,connector:"type2",chargingType:"ac",minPowerKW:"7",maxPricePaise:"1500"}));
  const filter = pipeline[0].$geoNear.query;
  assert.equal(filter.status,"approved");
  assert.equal(filter.availabilityStatus,"available");
  assert.equal(filter.locationVerified,true);
  assert.equal(filter.archivedAt,null);
  assert.equal(filter.connectorTypes,"type2");
  assert.equal(filter.chargingType,"ac");
  assert.deepEqual(filter.powerKW,{$gte:7});
  assert.deepEqual(filter.pricePerKWhPaise,{$lte:1500});
  const owner = pipeline.findIndex(s=>s.$match?.["owner.accountStatus"]==="active");
  assert.ok(owner>0 && owner<pipeline.findIndex(s=>s.$limit));
  assert.ok(pipeline.some(s=>s.$match?.["host.status"]==="approved"));
});
test("Discovery projects only explicitly public fields", () => {
  const fields = buildDiscoveryPipeline(parseDiscoveryQuery(base)).at(-1).$project;
  assert.deepEqual(Object.keys(fields).sort(), ["_id","chargingType","connectorTypes","powerKW","pricePerKWhPaise","currency","availabilityStatus","city","approximateLocation","distanceBandKm","bookingEnabled"].sort());
  assert.deepEqual(fields.bookingEnabled,{$literal:false});
});

test("Details validates IDs", () => {
  assert.equal(validateDiscoveryId("a".repeat(24)), "a".repeat(24));
  for (const id of ["bad", null, {}, "g".repeat(24)]) assert.throws(() => validateDiscoveryId(id), {status:400});
});
test("Details shares eligibility and public projection", () => {
  const id = "a".repeat(24);
  const p = buildDiscoveryDetailsPipeline(id);
  const nearby = buildDiscoveryPipeline(parseDiscoveryQuery(base));
  assert.equal(p[0].$match._id,id);
  for (const key of ["status","archivedAt","availabilityStatus","locationVerified","confirmsSafeAccess"]) assert.deepEqual(p[0].$match[key],nearby[0].$geoNear.query[key]);
  assert.ok(p.some(s=>s.$match?.["owner.accountStatus"]==="active"));
  assert.ok(p.some(s=>s.$match?.["host.status"]==="approved"));
  const fields = {...nearby.at(-1).$project}; delete fields.distanceBandKm;
  assert.deepEqual(p.at(-1).$project,fields);
});
test("Nearby membership and ordering use public grid distance", () => {
  const p=buildDiscoveryPipeline(parseDiscoveryQuery(base));
  assert.ok(p.some(s=>s.$match?.publicDistanceKm?.$lte===10));
  assert.deepEqual(p.find(s=>s.$sort).$sort,{publicDistanceKm:1,_id:1});
  assert.deepEqual(p.at(-1).$project.distanceBandKm,{$ceil:"$publicDistanceKm"});
});
