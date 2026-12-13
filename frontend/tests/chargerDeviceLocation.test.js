import test from "node:test";
import assert from "node:assert/strict";
import { assessDeviceLocation } from "../src/utils/chargerDeviceLocation.js";
const coords = { latitude: 21.1458, longitude: 79.0882 };
test("Accept low uncertainty device coordinates", () => { assert.equal(assessDeviceLocation({...coords,accuracy:20}).warning, ""); });
test("Accept 149 metre uncertainty with advisory warning", () => { const result=assessDeviceLocation({...coords,accuracy:149}); assert.equal(result.coordinates.latitude,"21.145800"); assert.equal(result.accuracy,149); assert.ok(result.warning); });
test("Unknown accuracy is advisory", () => { assert.ok(assessDeviceLocation(coords).warning); });
test("Reject invalid coordinates even with high accuracy", () => { for(const latitude of [91,NaN,Infinity,"21"]) assert.equal(assessDeviceLocation({...coords,latitude,accuracy:1}),null); });
