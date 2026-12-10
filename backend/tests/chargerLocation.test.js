import test from "node:test";
import assert from "node:assert/strict";

import Charger from "../src/models/charger.model.js";
import Host from "../src/models/host.model.js";

import { confirmChargerLocationSchema } from "../src/validators/charger.validator.js";

import { confirmChargerLocation } from "../src/services/charger.service.js";

const USER_ID = "507f1f77bcf86cd799439011";
const HOST_ID = "507f1f77bcf86cd799439012";
const CHARGER_ID = "507f1f77bcf86cd799439013";

// Generate valid location confirmation information
const validLocation = {
  longitude: 79.0882,
  latitude: 21.1458,
  expectedUpdatedAt: "2026-12-10T10:00:00.000Z",
};

// Create chainable database query mock
const mockQuery = (result) => ({
  async lean() {
    return result;
  },
});

// Mock an approved host account
const mockApprovedHost = (t) =>
  t.mock.method(Host, "findOne", () =>
    mockQuery({
      _id: HOST_ID,
      userId: USER_ID,
      status: "approved",
    }),
  );

// Accept valid charger coordinates
test("Accept valid charger location", () => {
  assert.equal(
    confirmChargerLocationSchema.safeParse(validLocation).success,
    true,
  );
});

// Reject invalid longitude values
test("Reject invalid charger longitude", () => {
  for (const longitude of [-181, 181, Infinity, "79"]) {
    assert.equal(
      confirmChargerLocationSchema.safeParse({
        ...validLocation,
        longitude,
      }).success,
      false,
    );
  }
});

// Reject invalid latitude values
test("Reject invalid charger latitude", () => {
  for (const latitude of [-91, 91, NaN, "21"]) {
    assert.equal(
      confirmChargerLocationSchema.safeParse({
        ...validLocation,
        latitude,
      }).success,
      false,
    );
  }
});

// Require current charger update timestamp
test("Require valid charger update timestamp", () => {
  for (const expectedUpdatedAt of [undefined, null, "invalid", 123]) {
    assert.equal(
      confirmChargerLocationSchema.safeParse({
        ...validLocation,
        expectedUpdatedAt,
      }).success,
      false,
    );
  }
});

// Prevent unauthorized location verification
test("Reject unauthorized charger location fields", () => {
  for (const field of [
    "locationVerified",
    "locationSource",
    "locationVerifiedAt",
    "hostId",
    "status",
  ]) {
    assert.equal(
      confirmChargerLocationSchema.safeParse({
        ...validLocation,
        [field]: true,
      }).success,
      false,
    );
  }
});

// Confirm location without granting verification
test("Confirm owned charger location securely", async (t) => {
  mockApprovedHost(t);

  const database = t.mock.method(
    Charger,
    "findOneAndUpdate",
    (filter, updates) =>
      mockQuery({
        _id: CHARGER_ID,
        status: "draft",
        ...updates.$set,
      }),
  );

  const result = await confirmChargerLocation(
    USER_ID,
    CHARGER_ID,
    validLocation,
  );

  const [filter, updates, options] = database.mock.calls[0].arguments;

  assert.equal(filter._id, CHARGER_ID);
  assert.equal(filter.hostId, HOST_ID);
  assert.equal(filter.status, "draft");
  assert.equal(filter.archivedAt, null);

  assert.equal(filter.updatedAt.toISOString(), validLocation.expectedUpdatedAt);

  assert.deepEqual(updates.$set.location.coordinates, [79.0882, 21.1458]);

  assert.equal(result.locationSource, "host_pin");
  assert.equal(result.locationVerified, false);
  assert.equal(result.locationVerifiedAt, null);

  assert.ok(result.locationConfirmedAt instanceof Date);
  assert.equal(options.runValidators, true);
});

// Prevent cross-account location modification
test("Reject location confirmation for unowned chargers", async (t) => {
  mockApprovedHost(t);

  t.mock.method(Charger, "findOneAndUpdate", () => mockQuery(null));

  t.mock.method(Charger, "findOne", () => mockQuery(null));

  await assert.rejects(
    () => confirmChargerLocation(USER_ID, CHARGER_ID, validLocation),
    { code: "CHARGER_NOT_FOUND" },
  );
});

// Protect submitted charger location
test("Reject location confirmation after submission", async (t) => {
  mockApprovedHost(t);

  t.mock.method(Charger, "findOneAndUpdate", () => mockQuery(null));

  t.mock.method(Charger, "findOne", () =>
    mockQuery({
      status: "pending_review",
    }),
  );

  await assert.rejects(
    () => confirmChargerLocation(USER_ID, CHARGER_ID, validLocation),
    { code: "CHARGER_NOT_EDITABLE" },
  );
});

// Reject stale location confirmation requests
test("Reject outdated charger location confirmation", async (t) => {
  mockApprovedHost(t);

  t.mock.method(Charger, "findOneAndUpdate", () => mockQuery(null));

  t.mock.method(Charger, "findOne", () =>
    mockQuery({
      status: "draft",
      updatedAt: new Date(),
    }),
  );

  await assert.rejects(
    () => confirmChargerLocation(USER_ID, CHARGER_ID, validLocation),
    { code: "CHARGER_LOCATION_CONFLICT" },
  );
});
