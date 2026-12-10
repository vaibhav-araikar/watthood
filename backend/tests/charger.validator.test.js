import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Charger from "../src/models/charger.model.js";

import {
  createChargerSchema,
  updateChargerSchema,
  chargerIdSchema,
} from "../src/validators/charger.validator.js";

// Generate valid charger draft information
const validCharger = {
  name: "Home EV Charger",
  description: "Private charging equipment",
  chargingType: "ac",
  connectorTypes: ["type2"],
  powerKW: 7.4,
  pricePerKWhPaise: 850,

  address: {
    addressLine1: "Development Test Address",
    city: "Nagpur",
    state: "Maharashtra",
    postalCode: "440001",
    country: "India",
  },

  confirmsSafeAccess: true,
};

// Accept valid charging equipment
test("Accept valid charger draft", () => {
  assert.equal(createChargerSchema.safeParse(validCharger).success, true);
});

// Reject unsupported charging current
test("Reject invalid charging type", () => {
  const result = createChargerSchema.safeParse({
    ...validCharger,
    chargingType: "invalid",
  });

  assert.equal(result.success, false);
});

// Reject invalid charging capacities
test("Reject invalid charger power", () => {
  for (const powerKW of [0, -1, 501, Infinity, "7.4"]) {
    const result = createChargerSchema.safeParse({
      ...validCharger,
      powerKW,
    });

    assert.equal(result.success, false);
  }
});

// Require supported and unique connectors
test("Reject invalid charger connectors", () => {
  for (const connectorTypes of [[], ["invalid"], ["type2", "type2"]]) {
    const result = createChargerSchema.safeParse({
      ...validCharger,
      connectorTypes,
    });

    assert.equal(result.success, false);
  }
});

// Require integer monetary amounts
test("Reject invalid charger prices", () => {
  for (const pricePerKWhPaise of [0, -100, 8.5, 10001, "850"]) {
    const result = createChargerSchema.safeParse({
      ...validCharger,
      pricePerKWhPaise,
    });

    assert.equal(result.success, false);
  }
});

// Validate installed charger address
test("Reject invalid charger postal code", () => {
  const result = createChargerSchema.safeParse({
    ...validCharger,

    address: {
      ...validCharger.address,
      postalCode: "123",
    },
  });

  assert.equal(result.success, false);
});

// Prevent unauthorized field injection
test("Reject unauthorized charger fields", () => {
  for (const field of [
    "hostId",
    "status",
    "location",
    "locationVerified",
    "reviewedBy",
    "availabilityStatus",
    "archivedAt",
  ]) {
    const result = createChargerSchema.safeParse({
      ...validCharger,
      [field]: true,
    });

    assert.equal(result.success, false);
  }
});

// Support partial charger updates
test("Accept partial charger updates", () => {
  assert.equal(
    updateChargerSchema.safeParse({
      name: "Updated Charger",
    }).success,
    true,
  );
});

// Reject empty charger updates
test("Reject empty charger updates", () => {
  assert.equal(updateChargerSchema.safeParse({}).success, false);
});

// Validate charger identifiers
test("Validate charger ID", () => {
  assert.equal(
    chargerIdSchema.safeParse(new mongoose.Types.ObjectId().toString()).success,
    true,
  );

  assert.equal(chargerIdSchema.safeParse("invalid").success, false);
});

// Verify safe initial charger state
test("Apply safe charger model defaults", async () => {
  const charger = new Charger({
    ...validCharger,
    hostId: new mongoose.Types.ObjectId(),
  });

  await charger.validate();

  assert.equal(charger.status, "draft");
  assert.equal(charger.availabilityStatus, "offline");
  assert.equal(charger.locationVerified, false);
  assert.equal(charger.acceptInstantBookings, false);
  assert.equal(charger.acceptScheduledBookings, false);
  assert.equal(charger.location, undefined);
});

// Prevent orphan charger records without host reference
test("Require charger host ID", async () => {
  const charger = new Charger(validCharger);

  await assert.rejects(() => charger.validate(), /hostId/);
});

// Validate GeoJSON coordinate ranges
test("Reject invalid charger coordinates", async () => {
  const charger = new Charger({
    ...validCharger,
    hostId: new mongoose.Types.ObjectId(),

    location: {
      type: "Point",
      coordinates: [200, 100],
    },
  });

  await assert.rejects(() => charger.validate(), /coordinates/);
});

// Accept longitude and latitude in correct GeoJSON order
test("Accept valid GeoJSON charger location", async () => {
  const charger = new Charger({
    ...validCharger,
    hostId: new mongoose.Types.ObjectId(),

    location: {
      type: "Point",
      coordinates: [79.0882, 21.1458],
    },
  });

  await charger.validate();

  assert.deepEqual([...charger.location.coordinates], [79.0882, 21.1458]);

  assert.equal(charger.locationVerified, false);
});

// Verify geospatial index configuration
test("Define charger geospatial index", () => {
  const index = Charger.schema
    .indexes()
    .find(([fields]) => fields.location === "2dsphere");

  assert.ok(index);
});
