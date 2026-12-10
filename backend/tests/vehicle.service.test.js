import test from "node:test";
import assert from "node:assert/strict";

import Vehicle from "../src/models/vehicle.model.js";

import {
  createVehicle,
  getVehicles,
  getVehicle,
  updateVehicle,
  archiveVehicle,
  setDefaultVehicle,
} from "../src/services/vehicle.service.js";

const USER_ID = "507f1f77bcf86cd799439011";

const VEHICLE_ID = "507f1f77bcf86cd799439012";

const validVehicle = {
  manufacturer: "Tata",
  model: "Nexon EV",
  nickname: "My EV",
  vehicleType: "car",
  batteryCapacityKWh: 40,
  connectorTypes: ["type2", "ccs2"],
};

// Generate sample database vehicle
const createSampleVehicle = (overrides = {}) => ({
  _id: VEHICLE_ID,
  userId: USER_ID,
  ...validVehicle,
  isDefault: false,
  archivedAt: null,
  ...overrides,
});

// Automatically select first vehicle as default
test("Create first vehicle as default", async (t) => {
  t.mock.method(Vehicle, "exists", async () => null);

  const database = t.mock.method(Vehicle, "create", async (data) =>
    createSampleVehicle(data),
  );

  const result = await createVehicle(USER_ID, validVehicle);

  assert.equal(result.isDefault, true);

  assert.equal(database.mock.calls[0].arguments[0].userId, USER_ID);
});

// Preserve existing default when adding another vehicle
test("Create additional vehicle without default selection", async (t) => {
  t.mock.method(Vehicle, "exists", async () => ({
    _id: VEHICLE_ID,
  }));

  t.mock.method(Vehicle, "create", async (data) => createSampleVehicle(data));

  const result = await createVehicle(USER_ID, validVehicle);

  assert.equal(result.isDefault, false);
});

// Handle simultaneous first vehicle creation
test("Handle concurrent default vehicle creation", async (t) => {
  t.mock.method(Vehicle, "exists", async () => null);

  let attempts = 0;

  t.mock.method(Vehicle, "create", async (data) => {
    attempts++;

    if (attempts === 1) {
      throw Object.assign(new Error("Duplicate default"), {
        code: 11000,
        keyPattern: {
          userId: 1,
        },
      });
    }

    return createSampleVehicle(data);
  });

  const result = await createVehicle(USER_ID, validVehicle);

  assert.equal(attempts, 2);
  assert.equal(result.isDefault, false);
});

// Retrieve only active vehicles owned by current user
test("Retrieve owned active vehicles", async (t) => {
  const database = t.mock.method(Vehicle, "find", () => ({
    sort() {
      return this;
    },

    async lean() {
      return [createSampleVehicle()];
    },
  }));

  const result = await getVehicles(USER_ID);

  assert.deepEqual(database.mock.calls[0].arguments[0], {
    userId: USER_ID,
    archivedAt: null,
  });

  assert.equal(result.length, 1);
  assert.equal(result[0].id, VEHICLE_ID);
  assert.equal(result[0].userId, undefined);
});

// Prevent access to vehicles belonging to another account
test("Restrict vehicle details to authenticated owner", async (t) => {
  const database = t.mock.method(Vehicle, "findOne", () => ({
    async lean() {
      return null;
    },
  }));

  const result = await getVehicle(USER_ID, VEHICLE_ID);

  assert.equal(result, null);

  assert.deepEqual(database.mock.calls[0].arguments[0], {
    _id: VEHICLE_ID,
    userId: USER_ID,
    archivedAt: null,
  });
});

// Prevent unauthorized field modification
test("Update only permitted vehicle fields", async (t) => {
  const database = t.mock.method(Vehicle, "findOneAndUpdate", () => ({
    async lean() {
      return createSampleVehicle({
        nickname: "Daily EV",
      });
    },
  }));

  const result = await updateVehicle(USER_ID, VEHICLE_ID, {
    nickname: "Daily EV",
    userId: "unauthorized",
    isDefault: true,
  });

  const [filter, update, options] = database.mock.calls[0].arguments;

  assert.deepEqual(filter, {
    _id: VEHICLE_ID,
    userId: USER_ID,
    archivedAt: null,
  });

  assert.deepEqual(update.$set, {
    nickname: "Daily EV",
  });

  assert.equal(options.runValidators, true);
  assert.equal(result.nickname, "Daily EV");
});

// Archive vehicle and preserve historical records
test("Archive vehicle without permanent deletion", async (t) => {
  const database = t.mock.method(Vehicle, "updateOne", async () => ({
    matchedCount: 1,
    modifiedCount: 1,
  }));

  const result = await archiveVehicle(USER_ID, VEHICLE_ID);

  const [filter, update] = database.mock.calls[0].arguments;

  assert.equal(filter.userId, USER_ID);
  assert.equal(filter.archivedAt, null);

  assert.ok(update.$set.archivedAt instanceof Date);
  assert.equal(update.$set.isDefault, false);

  assert.equal(result, true);
});

// Avoid unnecessary updates to existing default vehicle
test("Preserve already selected default vehicle", async (t) => {
  t.mock.method(Vehicle, "findOne", () => ({
    async lean() {
      return createSampleVehicle({
        isDefault: true,
      });
    },
  }));

  const database = t.mock.method(Vehicle, "updateMany", async () => {
    assert.fail("Unexpected database update");
  });

  const result = await setDefaultVehicle(USER_ID, VEHICLE_ID);

  assert.equal(result.isDefault, true);
  assert.equal(database.mock.callCount(), 0);
});

// Update the preferred electric vehicle
test("Select new default vehicle", async (t) => {
  t.mock.method(Vehicle, "findOne", () => ({
    async lean() {
      return createSampleVehicle();
    },
  }));

  const previous = t.mock.method(Vehicle, "updateMany", async () => ({
    modifiedCount: 1,
  }));

  const selected = t.mock.method(Vehicle, "findOneAndUpdate", () => ({
    async lean() {
      return createSampleVehicle({
        isDefault: true,
      });
    },
  }));

  const result = await setDefaultVehicle(USER_ID, VEHICLE_ID);

  assert.equal(previous.mock.callCount(), 1);
  assert.equal(selected.mock.callCount(), 1);

  assert.equal(previous.mock.calls[0].arguments[0].userId, USER_ID);

  assert.equal(result.isDefault, true);
});

// Handle simultaneous default vehicle updates
test("Reject conflicting default vehicle updates", async (t) => {
  t.mock.method(Vehicle, "findOne", () => ({
    async lean() {
      return createSampleVehicle();
    },
  }));

  t.mock.method(Vehicle, "updateMany", async () => ({
    modifiedCount: 1,
  }));

  t.mock.method(Vehicle, "findOneAndUpdate", () => ({
    async lean() {
      throw Object.assign(new Error("Duplicate default"), {
        code: 11000,
        keyPattern: {
          userId: 1,
        },
      });
    },
  }));

  await assert.rejects(() => setDefaultVehicle(USER_ID, VEHICLE_ID), {
    code: "DEFAULT_VEHICLE_CONFLICT",
  });
});
