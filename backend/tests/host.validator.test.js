import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Host from "../src/models/host.model.js";

import {
  createHostSchema,
  updateHostSchema,
  submitHostSchema,
} from "../src/validators/host.validator.js";

// Generate valid host application information
const validHost = {
  displayName: "Test Charging Host",

  propertyType: "independent_house",

  propertyAuthorization: "owner",

  address: {
    addressLine1: "Test Address",
    city: "Nagpur",
    state: "Maharashtra",
    postalCode: "440001",
    country: "India",
  },

  declarations: {
    hasPropertyPermission: true,
    acceptsSafetyRequirements: true,
    confirmsInformationAccuracy: true,
  },
};

// Accept valid host information
test("Accept valid host application", () => {
  assert.equal(createHostSchema.safeParse(validHost).success, true);
});

// Reject unsupported property types
test("Reject invalid property type", () => {
  const result = createHostSchema.safeParse({
    ...validHost,
    propertyType: "invalid",
  });

  assert.equal(result.success, false);
});

// Reject invalid property authorization
test("Reject invalid property authorization", () => {
  const result = createHostSchema.safeParse({
    ...validHost,
    propertyAuthorization: "invalid",
  });

  assert.equal(result.success, false);
});

// Validate Indian postal codes
test("Reject invalid postal code", () => {
  for (const postalCode of ["123", "000001", "abcdef"]) {
    const result = createHostSchema.safeParse({
      ...validHost,

      address: {
        ...validHost.address,
        postalCode,
      },
    });

    assert.equal(result.success, false);
  }
});

// Restrict initial host onboarding to India
test("Reject unsupported country", () => {
  const result = createHostSchema.safeParse({
    ...validHost,

    address: {
      ...validHost.address,
      country: "USA",
    },
  });

  assert.equal(result.success, false);
});

// Prevent unauthorized application field injection
test("Reject unauthorized host fields", () => {
  for (const field of [
    "userId",
    "status",
    "role",
    "reviewedBy",
    "reviewedAt",
    "submittedAt",
    "reviewNotes",
  ]) {
    const result = createHostSchema.safeParse({
      ...validHost,
      [field]: true,
    });

    assert.equal(result.success, false);
  }
});

// Prevent unauthorized nested address fields
test("Reject unauthorized address fields", () => {
  const result = createHostSchema.safeParse({
    ...validHost,

    address: {
      ...validHost.address,
      verified: true,
    },
  });

  assert.equal(result.success, false);
});

// Allow incomplete declarations in draft applications
test("Accept draft with unaccepted declarations", () => {
  const result = createHostSchema.safeParse({
    ...validHost,

    declarations: {
      ...validHost.declarations,
      hasPropertyPermission: false,
    },
  });

  assert.equal(result.success, true);
});

// Require all declarations before submission
test("Reject submission with incomplete declarations", () => {
  for (const field of Object.keys(validHost.declarations)) {
    const result = submitHostSchema.safeParse({
      ...validHost,

      declarations: {
        ...validHost.declarations,
        [field]: false,
      },
    });

    assert.equal(result.success, false);
  }
});

// Accept complete host application submission
test("Accept complete host submission", () => {
  assert.equal(submitHostSchema.safeParse(validHost).success, true);
});

// Support partial application updates
test("Accept partial host application update", () => {
  assert.equal(
    updateHostSchema.safeParse({
      displayName: "Updated Charging Host",
    }).success,
    true,
  );
});

// Reject empty application updates
test("Reject empty host application update", () => {
  assert.equal(updateHostSchema.safeParse({}).success, false);
});

// Verify host model default values
test("Apply host model defaults", async () => {
  const host = new Host({
    ...validHost,
    userId: new mongoose.Types.ObjectId(),
  });

  await host.validate();

  assert.equal(host.status, "draft");
  assert.equal(host.submittedAt, null);
  assert.equal(host.reviewedAt, null);
  assert.equal(host.reviewedBy, null);
});

// Require valid host account reference
test("Reject host without user ID", async () => {
  const host = new Host(validHost);

  await assert.rejects(() => host.validate(), /userId/);
});

// Allow only one host profile per account
test("Define unique host user index", () => {
  const index = Host.schema
    .indexes()
    .find(
      ([fields, options]) => fields.userId === 1 && options.unique === true,
    );

  assert.ok(index);
});
