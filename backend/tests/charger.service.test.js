import test from "node:test";
import assert from "node:assert/strict";

import Charger from "../src/models/charger.model.js";
import Host from "../src/models/host.model.js";

import {
  createCharger,
  getChargers,
  getCharger,
  updateCharger,
  archiveCharger,
} from "../src/services/charger.service.js";

const USER_ID = "507f1f77bcf86cd799439011";
const HOST_ID = "507f1f77bcf86cd799439012";
const CHARGER_ID = "507f1f77bcf86cd799439013";

// Generate valid charger information
const validCharger = {
  name: "Home EV Charger",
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

// Generate sample charger database record
const sampleCharger = (overrides = {}) => ({
  _id: CHARGER_ID,
  hostId: HOST_ID,
  ...validCharger,
  status: "draft",
  availabilityStatus: "offline",
  locationVerified: false,
  archivedAt: null,
  ...overrides,
});

// Create chainable database query mock
const mockQuery = (result) => ({
  sort() {
    return this;
  },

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

// Prevent charger registration without approved host profile
test("Reject charger operations for unapproved hosts", async (t) => {
  const hostLookup = t.mock.method(Host, "findOne", () => mockQuery(null));

  const database = t.mock.method(Charger, "create", async () =>
    assert.fail("Charger must not be created"),
  );

  await assert.rejects(() => createCharger(USER_ID, validCharger), {
    code: "HOST_NOT_APPROVED",
  });

  assert.deepEqual(hostLookup.mock.calls[0].arguments[0], {
    userId: USER_ID,
    status: "approved",
  });

  assert.equal(database.mock.callCount(), 0);
});

// Create chargers in a secure initial state
test("Create charger with safe initial state", async (t) => {
  mockApprovedHost(t);

  const database = t.mock.method(Charger, "create", async (data) =>
    sampleCharger(data),
  );

  const result = await createCharger(USER_ID, {
    ...validCharger,
    hostId: "unauthorized",
    status: "approved",
    locationVerified: true,
    availabilityStatus: "available",
    acceptInstantBookings: true,
  });

  const data = database.mock.calls[0].arguments[0];

  assert.equal(data.hostId, HOST_ID);
  assert.equal(result.status, "draft");
  assert.equal(result.locationVerified, false);
  assert.equal(result.availabilityStatus, "offline");
  assert.equal(result.acceptInstantBookings, false);
  assert.equal(result.acceptScheduledBookings, false);
});

// Restrict charger list to approved host
test("Retrieve only owned active chargers", async (t) => {
  mockApprovedHost(t);

  const database = t.mock.method(Charger, "find", () =>
    mockQuery([sampleCharger()]),
  );

  const result = await getChargers(USER_ID);

  assert.deepEqual(database.mock.calls[0].arguments[0], {
    hostId: HOST_ID,
    archivedAt: null,
  });

  assert.equal(result.length, 1);
  assert.equal(result[0].id, CHARGER_ID);
  assert.equal(result[0].hostId, undefined);
});

// Prevent cross-account charger access
test("Restrict charger details to its owner", async (t) => {
  mockApprovedHost(t);

  const database = t.mock.method(Charger, "findOne", () => mockQuery(null));

  const result = await getCharger(USER_ID, CHARGER_ID);

  assert.equal(result, null);

  assert.deepEqual(database.mock.calls[0].arguments[0], {
    _id: CHARGER_ID,
    hostId: HOST_ID,
    archivedAt: null,
  });
});

// Prevent unauthorized charger field modification
test("Update only permitted charger draft fields", async (t) => {
  mockApprovedHost(t);

  const database = t.mock.method(Charger, "findOneAndUpdate", () =>
    mockQuery(
      sampleCharger({
        name: "Updated Charger",
      }),
    ),
  );

  await updateCharger(USER_ID, CHARGER_ID, {
    name: "Updated Charger",
    hostId: "unauthorized",
    status: "approved",
    locationVerified: true,
  });

  const [filter, updates, options] = database.mock.calls[0].arguments;

  assert.equal(filter.hostId, HOST_ID);
  assert.equal(filter.status, "draft");
  assert.equal(filter.archivedAt, null);

  assert.deepEqual(updates.$set, {
    name: "Updated Charger",
  });

  assert.equal(options.runValidators, true);
});

// Reset stored location when charger address changes
test("Reset location verification after address update", async (t) => {
  mockApprovedHost(t);

  const database = t.mock.method(Charger, "findOneAndUpdate", () =>
    mockQuery(sampleCharger()),
  );

  await updateCharger(USER_ID, CHARGER_ID, {
    address: validCharger.address,
  });

  const updates = database.mock.calls[0].arguments[1];

  assert.equal(updates.$set.locationVerified, false);
  assert.equal(updates.$set.locationVerifiedAt, null);
  assert.equal(updates.$set.locationConfirmedAt, null);
  assert.equal(updates.$set.locationSource, "");

  // Reset both location and evidence when charger address changes
  assert.deepEqual(updates.$unset, {
    location: 1,
    verificationEvidence: 1,
  });
});

// Protect chargers that are no longer drafts
test("Reject editing submitted or approved chargers", async (t) => {
  mockApprovedHost(t);

  t.mock.method(Charger, "findOneAndUpdate", () => mockQuery(null));

  t.mock.method(Charger, "exists", async () => ({ _id: CHARGER_ID }));

  await assert.rejects(
    () =>
      updateCharger(USER_ID, CHARGER_ID, {
        name: "Unauthorized Update",
      }),

    {
      code: "CHARGER_NOT_EDITABLE",
    },
  );
});

// Handle missing or unauthorized charger updates
test("Reject updates to missing or unauthorized chargers", async (t) => {
  mockApprovedHost(t);

  t.mock.method(Charger, "findOneAndUpdate", () => mockQuery(null));

  const lookup = t.mock.method(Charger, "exists", async () => null);

  await assert.rejects(
    () =>
      updateCharger(USER_ID, CHARGER_ID, {
        name: "Updated Charger",
      }),

    {
      code: "CHARGER_NOT_FOUND",
    },
  );

  assert.equal(lookup.mock.calls[0].arguments[0].hostId, HOST_ID);
});

// Archive charger without deleting historical records
test("Archive owned charger draft safely", async (t) => {
  mockApprovedHost(t);

  const database = t.mock.method(Charger, "updateOne", async () => ({
    matchedCount: 1,
    modifiedCount: 1,
  }));

  const result = await archiveCharger(USER_ID, CHARGER_ID);

  const [filter, updates] = database.mock.calls[0].arguments;

  assert.equal(filter.hostId, HOST_ID);
  assert.equal(filter.status, "draft");
  assert.equal(filter.archivedAt, null);

  assert.ok(updates.$set.archivedAt instanceof Date);

  assert.equal(updates.$set.availabilityStatus, "offline");
  assert.equal(updates.$set.acceptInstantBookings, false);
  assert.equal(updates.$set.acceptScheduledBookings, false);

  assert.equal(result, true);
});

// Prevent direct removal of approved charging equipment
test("Reject removal of non-draft chargers", async (t) => {
  mockApprovedHost(t);

  t.mock.method(Charger, "updateOne", async () => ({ matchedCount: 0 }));

  t.mock.method(Charger, "exists", async () => ({ _id: CHARGER_ID }));

  await assert.rejects(() => archiveCharger(USER_ID, CHARGER_ID), {
    code: "CHARGER_NOT_EDITABLE",
  });
});
