// Synthetic locations and response objects. No map SDK, account or database.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { defaultFilters, publicPosition, sameListing, searchParams } from "../frontend/src/utils/discovery.js";
import { CONNECTORS } from "../frontend/src/utils/charger.js";
import { canReveal } from "../frontend/src/utils/bookingDetails.js";
import { LOCATION_LEAD_MS, locationAllowed } from "../backend/src/utils/bookingLocation.js";
import { publicCharger, parseDiscoveryQuery, buildDiscoveryPipeline, buildDiscoveryDetailsPipeline } from "../backend/src/utils/discovery.js";

const id = "a".repeat(24);
const place = { lat: 19.01, lng: 72.88 };
const pin = { latitude: place.lat, longitude: place.lng };
const sample = () => ({
  _id: id, chargingType: "ac", connectorTypes: ["type2"], powerKW: 7.4,
  currency: "INR", availabilityStatus: "available", pricePerKWhPaise: 850,
  approximateLocation: { ...pin }, city: "Mumbai", distanceBandKm: 2, bookingEnabled: false,
});
const search = filters => searchParams(place, { ...defaultFilters, ...filters });
const query = filters => parseDiscoveryQuery(Object.fromEntries(
  Object.entries(search(filters)).map(([key, value]) => [key, String(value)]),
));

for (const [price, expected] of [[".01", 1], ["0.29", 29], ["8.5", 850], ["9.99", 999], ["100.00", 10000]]) {
  test("Exact maximum price in paise for " + price, () => {
    const options = query({ maxPrice: price });
    assert.equal(options.maxPricePaise, expected);
    assert.equal(buildDiscoveryPipeline(options)[0].$geoNear.query.pricePerKWhPaise.$lte, expected);
  });
}
test("Reject fractions of a paise without silently increasing a cap", () => {
  for (const maxPrice of ["0.009", "8.999", "1e1", "100.01", "-4", "not a price", "0x10", "1,25"]) {
    assert.throws(() => search({ maxPrice }));
  }
});
test("All displayed connectors pass through the server filters", () => {
  for (const connector of Object.keys(CONNECTORS)) {
    const opts = query({ connector, chargingType: "dc", radiusKm: "50", minPowerKW: "10.2" });
    const f = buildDiscoveryPipeline(opts)[0].$geoNear.query;
    assert.equal(f.connectorTypes, connector);
    assert.equal(f.chargingType, "dc");
    assert.equal(f.powerKW.$gte, 10.2);
    assert.equal(opts.radiusKm, 50);
  }
});
test("Out of range filters stop before a request", () => {
  for (const invalid of [{ minPowerKW: "501" }, { radiusKm: "0.99" }, { connector: "invalid" }, { chargingType: "fast" }]) {
    assert.throws(() => search(invalid));
  }
});
test("Reset leaves no hidden connector, price, power or charging type", () => {
  assert.deepEqual(search({}), { lat: "19.010000", lng: "72.880000", radiusKm: 10, limit: 50 });
});
test("The newest position must have been verified before list limits or detail output", () => {
  for (const p of [buildDiscoveryPipeline(query({})), buildDiscoveryDetailsPipeline(id)]) {
    const index = p.findIndex(s => s.$match?.$expr);
    assert.ok(index > 0 && index < p.findIndex(s => s.$limit));
    assert.deepEqual(p[index].$match.$expr, { $gte: ["$locationVerifiedAt", "$locationConfirmedAt"] });
  }
});
test("Grid point including valid zero, signed values and edges", () => {
  for (const [latitude, longitude] of [[0, 0], [-12.34, 13.1], [90, -180], [-90, 180]]) {
    const row = publicCharger({ ...sample(), approximateLocation: { latitude, longitude } });
    assert.deepEqual(publicPosition(row), { lat: latitude, lng: longitude });
  }
});
for (const [label, values] of [
  ["extra latitude precision", { ...pin, latitude: 19.012345 }],
  ["extra longitude precision", { ...pin, longitude: 72.88001 }],
  ["string", { ...pin, longitude: "72.88" }],
  ["off Earth", { ...pin, latitude: 90.01 }],
  ["missing pin", null], ["non-finite", { ...pin, longitude: Infinity }],
]) {
  test("Both public boundaries refuse " + label, () => {
    const row = { ...sample(), approximateLocation: values, location: { coordinates: [72.88123, 19.01432] } };
    assert.equal(publicPosition(row), null);
    assert.equal(publicCharger(row), null);
    assert.equal(publicCharger(row, true), null);
  });
}
test("Only public fields and coarse location survive the response boundary", () => {
  const input = { ...sample(), _id: { toHexString: () => id }, bookingEnabled: true,
    owner: { phone: "private" }, address: { city: "private" }, location: { coordinates: [1, 2] },
    candidateDistance: 55, approximateLocation: { ...pin, street: "private" } };
  const details = sample();
  delete details.distanceBandKm;
  assert.deepEqual(publicCharger(input), details);
  assert.deepEqual(publicCharger(input, true), sample());
});
test("Invalid public metadata is suppressed, including contact hints in city", () => {
  for (const overrides of [
    { city: "call me" }, { city: "user@example.test" }, { city: "Mumbai९" }, { city: "Mumbai²" },
    { city: " " }, { city: null }, { city: "Mumbai\n" }, { connectorTypes: ["unknown"] },
    { powerKW: "private" }, { pricePerKWhPaise: 2.3 }, { _id: "" }, { availabilityStatus: "offline" },
  ]) assert.equal(publicCharger({ ...sample(), ...overrides }), null);
  assert.equal(publicCharger({ ...sample(), city: "मुंबई" }).city, "मुंबई");
});
test("Distances are bounded integer bands and are never in direct details", () => {
  for (const distanceBandKm of [-1, 0.5, null, 51]) {
    const r = { ...sample(), distanceBandKm };
    assert.equal(publicCharger(r, true), null);
    assert.equal(Object.hasOwn(publicCharger(r), "distanceBandKm"), false);
  }
});
test("Stale or mismatched details cannot confirm a previous listing", () => {
  assert.equal(sameListing(sample(), publicCharger(sample())), true);
  for (const delta of [
    { _id: "b".repeat(24) }, { city: "Nagpur" }, { connectorTypes: ["ccs2"] }, { powerKW: 8 },
    { pricePerKWhPaise: 851 }, { currency: "USD" }, { chargingType: "dc" }, { availabilityStatus: "offline" },
    { approximateLocation: { ...pin, longitude: 72.89 } },
  ]) assert.equal(sameListing(sample(), { ...sample(), ...delta }), false);
  assert.equal(sameListing(sample(), null), false);
});

function booking() {
  const start = new Date("2027-01-03T06:00:00.000Z"), end = new Date(+start + 3600000);
  const verified = new Date(+start - 2 * LOCATION_LEAD_MS);
  const account = { accountStatus: "active", emailVerifiedAt: verified };
  return {
    driver: { ...account, _id: "driver", role: "driver" },
    owner: { ...account, _id: "owner", role: "verified_host" },
    host: { _id: "host", userId: "owner", status: "approved" },
    charger: { _id: id, hostId: "host", status: "approved", archivedAt: null, confirmsSafeAccess: true,
      availabilityStatus: "available", locationVerified: true, locationVerifiedAt: verified, locationConfirmedAt: verified },
    booking: { status: "confirmed", startsAt: start, endsAt: end, driverId: "driver", hostId: "host", chargerId: id },
    now: start,
  };
}
for (const status of ["requested", "rejected", "cancelled", "expired", "no_show", "completed", "confirmed", "in_progress"]) {
  test("Server and driver reveal window agree for " + status, () => {
    const b = booking();
    b.booking.status = status;
    for (const [dt, inside] of [[-LOCATION_LEAD_MS - 1, false], [-LOCATION_LEAD_MS, true], [0, true], [3599999, true], [3600000, false]]) {
      b.now = new Date(+b.booking.startsAt + dt);
      const expected = inside && ["confirmed", "in_progress"].includes(status);
      assert.equal(canReveal(b.booking, +b.now), expected);
      assert.equal(locationAllowed(b), expected);
    }
  });
}
test("An accepted booking alone cannot release a changed or unauthorized address", () => {
  for (const [name, changes] of [
    ["booking", { safetyCancelledBy: "driver" }], ["driver", { _id: "other" }],
    ["owner", { accountStatus: "disabled" }], ["host", { status: "suspended" }],
    ["charger", { locationVerified: false }], ["charger", { locationConfirmedAt: booking().now }],
    ["charger", { confirmsSafeAccess: false }], ["charger", { hostId: "other" }],
  ]) {
    const b = booking();
    Object.assign(b[name], changes);
    assert.equal(locationAllowed(b), false);
  }
});

// Exercise the real route handlers with model and middleware doubles.
// The local middleware substitutes do not verify real authentication.
test("List and detail handlers both use the public serializer and prevent caching", async () => {
  const fixture = { routes: {}, rows: [] };
  globalThis.__discoveryFixture = fixture;
  const mocks = new Map([
    ["express", "export default {Router:()=>({use:f=>globalThis.__discoveryFixture.cache=f,get:(k,...f)=>globalThis.__discoveryFixture.routes[k]=f.at(-1)})}"],
    ["mongoose", "export default {Types:{ObjectId:class{}}}"],
    ["../models/charger.model.js", "export default {aggregate:()=>({option:()=>globalThis.__discoveryFixture.rows})}"],
    ["../middleware/auth.middleware.js", "export const authenticate=1,requireVerifiedAccount=1,requireRoles=()=>1"],
    ["../middleware/chargerRateLimit.middleware.js", "export const chargerReadLimiter=1"],
  ]);
  const hooks = registerHooks({resolve(specifier, context, next) {
    if (context.parentURL?.endsWith("/routes/discovery.routes.js") && mocks.has(specifier)) {
      return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(mocks.get(specifier)) };
    }
    return next(specifier, context);
  }});
  try {
    await import("../backend/src/routes/discovery.routes.js");
    const res = { set: (key, value) => assert.deepEqual([key, value], ["Cache-Control", "no-store"]),
      status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    let called = false;
    fixture.cache({}, res, () => { called = true; });
    assert.ok(called);
    const run = async path => {
      res.body = null;
      res.code = 200;
      await fixture.routes[path]({query: path === "/nearby" ? {lat:"19",lng:"72"} : {},params:{id}}, res, e => { throw e; });
      return res.body;
    };
    const invalid = { ...sample(), approximateLocation: { ...pin, latitude: 19.01033 } };
    fixture.rows = [{ ...sample(), address: "private" }, invalid];
    assert.deepEqual((await run("/nearby")).data.chargers, [sample()]);
    assert.deepEqual((await run("/chargers/:id")).data.charger, publicCharger(sample()));
    fixture.rows = [invalid];
    assert.equal((await run("/chargers/:id")).success, false);
    assert.equal(res.code, 404);
    fixture.rows = [];
    await run("/chargers/:id");
    assert.equal(res.code, 404);
  } finally {
    hooks.deregister();
    delete globalThis.__discoveryFixture;
  }
});
