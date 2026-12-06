import test from "node:test";

import assert from "node:assert/strict";

import { updateProfileSchema } from "../src/validators/profile.validator.js";

// Accept valid profile data
test("Accept valid profile update", () => {
  const result = updateProfileSchema.safeParse({
    name: "Test User",
  });

  assert.equal(result.success, true);
});

// Remove unnecessary spaces
test("Trim profile name", () => {
  const result = updateProfileSchema.parse({
    name: "  Test User  ",
  });

  assert.equal(result.name, "Test User");
});

// Reject missing name
test("Reject missing profile name", () => {
  const result = updateProfileSchema.safeParse({});

  assert.equal(result.success, false);
});

// Reject short name
test("Reject short profile name", () => {
  const result = updateProfileSchema.safeParse({
    name: "V",
  });

  assert.equal(result.success, false);
});

// Reject long name
test("Reject profile name exceeding 80 characters", () => {
  const result = updateProfileSchema.safeParse({
    name: "A".repeat(81),
  });

  assert.equal(result.success, false);
});

// Reject invalid name type
test("Reject invalid profile name type", () => {
  const result = updateProfileSchema.safeParse({
    name: 12345,
  });

  assert.equal(result.success, false);
});

// Reject unauthorized profile fields
test("Reject unauthorized profile field modification", () => {
  const protectedFields = {
    role: "verified_host",
    accountStatus: "active",
    email: "another@example.com",
    phone: "+919876543210",
    emailVerifiedAt: new Date().toISOString(),
    passwordHash: "invalid-hash",
    profileImage: "https://example.com/image.png",
    userId: "another-user-id",
  };

  for (const [field, value] of Object.entries(protectedFields)) {
    const result = updateProfileSchema.safeParse({
      name: "Test User",
      [field]: value,
    });

    assert.equal(result.success, false, `${field} must not be editable`);
  }
});
