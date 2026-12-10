import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Vehicle from "../src/models/vehicle.model.js";

import {
  createVehicleSchema,
  updateVehicleSchema,
  vehicleIdSchema,
} from "../src/validators/vehicle.validator.js";

// Generate valid vehicle information
const validVehicle = {
  manufacturer: "Tata",
  model: "Nexon EV",
  nickname: "My EV",
  vehicleType: "car",
  batteryCapacityKWh: 40,
  connectorTypes: ["type2", "ccs2"],
};

// Validate complete vehicle information
test("Accept valid electric vehicle", () => {
  const result = createVehicleSchema.safeParse(validVehicle);

  assert.equal(result.success, true);
});

// Allow optional vehicle nickname
test("Accept vehicle without nickname", () => {
  const { nickname, ...data } = validVehicle;

  assert.equal(
    createVehicleSchema.safeParse(data).success,
    true,
  );
});

// Remove unnecessary whitespace
test("Trim vehicle manufacturer and model", () => {
  const result = createVehicleSchema.parse({
    ...validVehicle,
    manufacturer: "  Tata  ",
    model: "  Nexon EV  ",
  });

  assert.equal(result.manufacturer, "Tata");
  assert.equal(result.model, "Nexon EV");
});

// Reject invalid vehicle categories
test("Reject unsupported vehicle type", () => {
  const result = createVehicleSchema.safeParse({
    ...validVehicle,
    vehicleType: "invalid",
  });

  assert.equal(result.success, false);
});

// Reject invalid battery capacities
test("Reject invalid battery capacity", () => {
  for (const capacity of [0, -10, 501, Infinity, NaN, "40"]) {
    const result = createVehicleSchema.safeParse({
      ...validVehicle,
      batteryCapacityKWh: capacity,
    });

    assert.equal(result.success, false);
  }
});

// Require charging connector information
test("Reject empty charging connectors", () => {
  const result = createVehicleSchema.safeParse({
    ...validVehicle,
    connectorTypes: [],
  });

  assert.equal(result.success, false);
});

// Reject unsupported charging connectors
test("Reject invalid charging connector", () => {
  const result = createVehicleSchema.safeParse({
    ...validVehicle,
    connectorTypes: ["invalid"],
  });

  assert.equal(result.success, false);
});

// Prevent duplicate charging connectors
test("Reject duplicate charging connectors", () => {
  const result = createVehicleSchema.safeParse({
    ...validVehicle,
    connectorTypes: ["type2", "type2"],
  });

  assert.equal(result.success, false);
});

// Prevent unauthorized vehicle field injection
test("Reject unauthorized vehicle fields", () => {
  for (const field of ["userId", "isDefault", "archivedAt", "_id"]) {
    const result = createVehicleSchema.safeParse({
      ...validVehicle,
      [field]: true,
    });

    assert.equal(result.success, false);
  }
});

// Support partial vehicle updates
test("Accept partial vehicle update", () => {
  const result = updateVehicleSchema.safeParse({
    nickname: "Daily EV",
  });

  assert.equal(result.success, true);
});

// Reject empty vehicle updates
test("Reject empty vehicle update", () => {
  assert.equal(
    updateVehicleSchema.safeParse({}).success,
    false,
  );
});

// Prevent unauthorized ownership changes
test("Reject unauthorized vehicle updates", () => {
  const result = updateVehicleSchema.safeParse({
    userId: new mongoose.Types.ObjectId().toString(),
    isDefault: true,
  });

  assert.equal(result.success, false);
});

// Validate vehicle identifiers
test("Accept valid vehicle ID", () => {
  const id = new mongoose.Types.ObjectId().toString();

  assert.equal(vehicleIdSchema.safeParse(id).success, true);
});

// Reject invalid vehicle identifiers
test("Reject invalid vehicle ID", () => {
  for (const id of ["", "invalid", null, 123]) {
    assert.equal(vehicleIdSchema.safeParse(id).success, false);
  }
});

// Verify vehicle database defaults
test("Apply vehicle model defaults", async () => {
  const vehicle = new Vehicle({
    ...validVehicle,
    userId: new mongoose.Types.ObjectId(),
  });

  await vehicle.validate();
  assert.equal(vehicle.isDefault, false);
  assert.equal(vehicle.archivedAt, null);
});

// Require a valid vehicle owner
test("Reject vehicle without owner", async () => {
  const vehicle = new Vehicle(validVehicle);

  const error = await vehicle.validate().then(() => assert.fail("Expected validation error"), (error) => error);

  assert.ok(error.errors.userId);
});

// Verify duplicate connector protection at database model level
test("Reject duplicate connectors in vehicle model", async () => {
  const vehicle = new Vehicle({
    ...validVehicle,
    userId: new mongoose.Types.ObjectId(),
    connectorTypes: ["type2", "type2"],
  });

  const error = await vehicle.validate().then(() => assert.fail("Expected validation error"), (error) => error);

  assert.ok(error.errors.connectorTypes);
});

// Verify unique default vehicle index configuration
test("Define unique default vehicle index", () => {
  const indexes = Vehicle.schema.indexes();

  const defaultIndex = indexes.find(
    ([fields, options]) =>
      fields.userId === 1 &&
      options.unique === true &&
      options.partialFilterExpression?.isDefault === true,
  );

  assert.ok(defaultIndex);
});
