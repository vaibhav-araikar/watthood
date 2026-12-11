import test from "node:test";
import assert from "node:assert/strict";
import { requestHostOtpSchema, verifyHostOtpSchema } from "../src/validators/hostOtp.validator.js";
import { generateChallengeId } from "../src/utils/otp.js";

const valid = { challengeId: generateChallengeId(), otp: "012345" };

test("Accept host OTP request", () => assert.equal(requestHostOtpSchema.safeParse({}).success, true));
test("Reject custom host OTP destination", () => assert.equal(requestHostOtpSchema.safeParse({ email: "other@example.com" }).success, false));
test("Accept valid host OTP verification", () => assert.equal(verifyHostOtpSchema.safeParse(valid).success, true));
test("Reject invalid host OTP challenge", () => {
  for (const challengeId of ["", "invalid", "507f1f77bcf86cd799439011", null, 123]) {
    assert.equal(verifyHostOtpSchema.safeParse({ ...valid, challengeId }).success, false);
  }
});
test("Reject invalid host OTP format", () => {
  for (const otp of ["123", "1234567", "abcdef", 123456]) {
    assert.equal(verifyHostOtpSchema.safeParse({ ...valid, otp }).success, false);
  }
});
test("Reject unauthorized host activation fields", () => {
  for (const field of ["role", "userId", "email", "status", "verified"]) {
    assert.equal(verifyHostOtpSchema.safeParse({ ...valid, [field]: true }).success, false);
  }
});
