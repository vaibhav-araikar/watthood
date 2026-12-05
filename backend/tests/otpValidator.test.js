import test from "node:test";
import assert from "node:assert/strict";

import {
  requestOtpSchema,
  verifyOtpSchema,
} from "../src/validators/otp.validator.js";

// Test valid OTP request
test("Accept email OTP request", () => {
  assert.equal(
    requestOtpSchema.safeParse({
      channel: "email",
    }).success,
    true,
  );
});

// Reject unsupported OTP channels
test("Reject phone OTP request", () => {
  assert.equal(
    requestOtpSchema.safeParse({
      channel: "phone",
    }).success,
    false,
  );
});

// Prevent unauthorized OTP destinations
test("Reject custom OTP destination", () => {
  const result = requestOtpSchema.safeParse({
    channel: "email",
    destination: "another@example.com",
  });

  assert.equal(result.success, false);
});

// Test valid OTP verification request
test("Accept valid OTP verification request", () => {
  const result = verifyOtpSchema.safeParse({
    channel: "email",
    challengeId: "550e8400-e29b-41d4-a716-446655440000",
    otp: "012345",
  });

  assert.equal(result.success, true);
});

// Test invalid OTP verification request
test("Reject invalid OTP verification request", () => {
  const result = verifyOtpSchema.safeParse({
    channel: "email",
    challengeId: "invalid-id",
    otp: "123",
  });

  assert.equal(result.success, false);
});

// Reject unsupported phone OTP verification
test("Reject phone OTP verification request", () => {
  const result = verifyOtpSchema.safeParse({
    channel: "phone",
    challengeId: "550e8400-e29b-41d4-a716-446655440000",
    otp: "012345",
  });

  assert.equal(result.success, false);
});
