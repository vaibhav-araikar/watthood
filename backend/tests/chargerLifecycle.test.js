import test from "node:test";
import assert from "node:assert/strict";

import mongoose from "mongoose";
import Booking from "../src/models/booking.model.js";
import Charger from "../src/models/charger.model.js";
import Host from "../src/models/host.model.js";

import { EVIDENCE_TYPES } from "../src/models/chargerEvidence.schema.js";

import {
  submitChargerSchema,
  updateChargerAvailabilitySchema,
} from "../src/validators/chargerLifecycle.validator.js";

import { getChargerReadiness } from "../src/utils/chargerReadiness.js";

import {
  submitCharger,
  updateChargerAvailability,
} from "../src/services/charger.service.js";

const USER_ID = "507f1f77bcf86cd799439011";
const HOST_ID = "507f1f77bcf86cd799439012";
const CHARGER_ID = "507f1f77bcf86cd799439013";

const now = new Date();

const revision = {
  expectedUpdatedAt: now.toISOString(),
};

// Generate complete synthetic charger verification information
const createReadyCharger = (overrides = {}) => ({
  _id: CHARGER_ID,
  hostId: HOST_ID,

  status: "draft",
  availabilityStatus: "offline",

  updatedAt: now,

  location: {
    type: "Point",
    coordinates: [79.0882, 21.1458],
  },

  locationSource: "host_pin",
  locationConfirmedAt: now,
  locationVerified: false,
  locationVerifiedAt: null,

  confirmsSafeAccess: true,

  configuration: {
    equipment: {
      manufacturer: "Test Manufacturer",
      model: "Test Charger",
    },

    metering: {
      type: "integrated",
    },

    safety: {
      acceptsElectricalSafetyRequirements: true,
      confirmsEquipmentCondition: true,
      agreesToProvideEvidence: true,
    },

    timeZone: "Asia/Kolkata",

    operatingHours: [
      {
        day: 1,
        opensAt: "08:00",
        closesAt: "20:00",
      },
    ],
  },

  verificationEvidence: Object.fromEntries(
    EVIDENCE_TYPES.map((type) => [
      type,
      {
        image: Buffer.from("test-fixture"),
        contentType: "image/webp",
        uploadedAt: now,
      },
    ]),
  ),

  ...overrides,
});

// Create chainable database query mock
const mockQuery = (result) => ({
  select() {
    return this;
  },

  async lean() {
    return result;
  },
});

// Mock approved host and owned charger queries
const mockCharger = (t, charger) => {
  t.mock.method(Host, "findOne", () =>
    mockQuery({
      _id: HOST_ID,
      status: "approved",
    }),
  );

  t.mock.method(Charger, "findOne", () => mockQuery(charger));
};

// Validate charger submission requests
test("Validate charger submission request", () => {
  assert.equal(submitChargerSchema.safeParse(revision).success, true);

  assert.equal(submitChargerSchema.safeParse({}).success, false);

  assert.equal(
    submitChargerSchema.safeParse({
      ...revision,
      status: "approved",
    }).success,
    false,
  );
});

// Restrict host-controlled availability states
test("Validate host availability changes", () => {
  for (const availabilityStatus of ["offline", "available", "maintenance"]) {
    assert.equal(
      updateChargerAvailabilitySchema.safeParse({
        ...revision,
        availabilityStatus,
      }).success,
      true,
    );
  }

  assert.equal(
    updateChargerAvailabilitySchema.safeParse({
      ...revision,
      availabilityStatus: "occupied",
    }).success,
    false,
  );

  assert.equal(
    updateChargerAvailabilitySchema.safeParse({
      ...revision,
      availabilityStatus: "available",
      acceptInstantBookings: true,
    }).success,
    false,
  );
});

// Accept complete charger verification information
test("Accept complete charger submission readiness", () => {
  assert.deepEqual(getChargerReadiness(createReadyCharger()), {
    ready: true,
    missing: [],
  });
});

// Reject incomplete installation information
test("Reject incomplete charger location and configuration", () => {
  const result = getChargerReadiness(
    createReadyCharger({
      location: null,
      configuration: null,
      confirmsSafeAccess: false,
    }),
  );

  assert.equal(result.ready, false);
  assert.equal(result.missing.length, 3);
});

// Require metering, operating hours and safety declarations
test("Reject incomplete operational readiness", () => {
  const charger = createReadyCharger();

  charger.configuration.metering.type = "not_configured";

  charger.configuration.operatingHours = [];

  charger.configuration.safety.confirmsEquipmentCondition = false;

  const result = getChargerReadiness(charger);

  assert.equal(result.ready, false);
  assert.equal(result.missing.length, 3);
});

// Require all five verification evidence categories
test("Reject missing charger verification evidence", () => {
  const charger = createReadyCharger();

  delete charger.verificationEvidence.meter;

  const result = getChargerReadiness(charger);

  assert.equal(result.ready, false);

  assert.ok(result.missing.includes("Upload meter evidence"));
});

// Submit without granting verification or availability
test("Submit charger for review safely", async (t) => {
  const charger = createReadyCharger();

  mockCharger(t, charger);

  const database = t.mock.method(
    Charger,
    "findOneAndUpdate",
    (filter, update) =>
      mockQuery({
        ...charger,
        ...update.$set,
      }),
  );

  const result = await submitCharger(USER_ID, CHARGER_ID, revision);

  const [filter, update] = database.mock.calls[0].arguments;

  assert.equal(filter.hostId, HOST_ID);
  assert.equal(filter.status, "draft");

  assert.deepEqual(filter["verificationEvidence.meter.image"], {
    $exists: true,
  });

  assert.equal(result.status, "pending_review");
  assert.equal(result.locationVerified, false);
  assert.equal(result.availabilityStatus, "offline");
  assert.equal(result.acceptInstantBookings, false);
  assert.equal(result.acceptScheduledBookings, false);

  assert.ok(update.$set.submittedAt instanceof Date);

  assert.equal(result.verificationEvidence, undefined);
});

// Prevent incomplete charger submission
test("Reject incomplete charger submission in service", async (t) => {
  mockCharger(
    t,
    createReadyCharger({
      verificationEvidence: {},
    }),
  );

  const database = t.mock.method(Charger, "findOneAndUpdate", () =>
    assert.fail("Incomplete charger must not be submitted"),
  );

  await assert.rejects(() => submitCharger(USER_ID, CHARGER_ID, revision), {
    code: "CHARGER_NOT_READY",
  });

  assert.equal(database.mock.callCount(), 0);
});

// Prevent unauthorized charger lifecycle operations
test("Reject unowned charger submission", async (t) => {
  mockCharger(t, null);

  await assert.rejects(() => submitCharger(USER_ID, CHARGER_ID, revision), {
    code: "CHARGER_NOT_FOUND",
  });
});

// Prevent stale charger submission requests
test("Reject stale charger lifecycle revision", async (t) => {
  mockCharger(t, createReadyCharger());

  await assert.rejects(
    () =>
      submitCharger(USER_ID, CHARGER_ID, {
        expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
      }),
    { code: "CHARGER_REVISION_CONFLICT" },
  );
});

// Prevent pending chargers from becoming available
test("Reject availability for unapproved chargers", async (t) => {
  mockCharger(
    t,
    createReadyCharger({
      status: "pending_review",
    }),
  );

  await assert.rejects(
    () =>
      updateChargerAvailability(USER_ID, CHARGER_ID, {
        ...revision,
        availabilityStatus: "available",
      }),
    { code: "CHARGER_NOT_APPROVED" },
  );
});

// Require independent location verification before availability
test("Reject availability with unverified charger location", async (t) => {
  mockCharger(
    t,
    createReadyCharger({
      status: "approved",
    }),
  );

  await assert.rejects(
    () =>
      updateChargerAvailability(USER_ID, CHARGER_ID, {
        ...revision,
        availabilityStatus: "available",
      }),
    { code: "CHARGER_LOCATION_NOT_VERIFIED" },
  );
});

// Allow approved and verified chargers to change availability
test("Enable availability for independently verified chargers", async (t) => {
  const charger = createReadyCharger({
    status: "approved",
    locationVerified: true,
    locationVerifiedAt: now,
  });

  mockCharger(t, charger);
  const session = {};
  t.mock.method(mongoose.connection, "transaction", async (run) => run(session));
  t.mock.method(Booking, "exists", () => ({ session: async (value) => {
    assert.equal(value, session);
    return null;
  }}));

  const database = t.mock.method(
    Charger,
    "findOneAndUpdate",
    (filter, update) =>
      mockQuery({
        ...charger,
        ...update.$set,
      }),
  );

  const result = await updateChargerAvailability(USER_ID, CHARGER_ID, {
    ...revision,
    availabilityStatus: "available",
  });

  const [filter] = database.mock.calls[0].arguments;

  assert.equal(filter.status, "approved");
  assert.equal(filter.locationVerified, true);

  assert.equal(result.availabilityStatus, "available");
  assert.equal(result.acceptInstantBookings, false);
  assert.equal(result.acceptScheduledBookings, false);
});

// Prevent availability changes during charging sessions
test("Protect occupied charger availability", async (t) => {
  mockCharger(
    t,
    createReadyCharger({
      status: "approved",
      availabilityStatus: "occupied",
    }),
  );

  await assert.rejects(
    () =>
      updateChargerAvailability(USER_ID, CHARGER_ID, {
        ...revision,
        availabilityStatus: "offline",
      }),
    { code: "CHARGER_OCCUPIED" },
  );
});
