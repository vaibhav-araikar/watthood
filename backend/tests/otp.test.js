import test from "node:test";
import assert from "node:assert/strict";

import {
  generateOtp,
  generateChallengeId,
  isValidOtp,
  hashOtp,
  compareOtp,
  getOtpExpiry,
  getOtpResendTime,
  OTP_EXPIRY,
  OTP_RESEND_COOLDOWN,
} from "../src/utils/otp.js";

// Test-only OTP secret
process.env.OTP_HASH_SECRET = "c".repeat(64);

// Test OTP generation
test("Generate valid 6-digit OTP", () => {
  const otp = generateOtp();

  assert.equal(otp.length, 6);
  assert.equal(isValidOtp(otp), true);
});

// Test OTP format validation
test("Reject invalid OTP format", () => {
  assert.equal(isValidOtp("12345"), false);
  assert.equal(isValidOtp("1234567"), false);
  assert.equal(isValidOtp("abcdef"), false);
  assert.equal(isValidOtp(123456), false);
  assert.equal(isValidOtp("012345"), true);
});

// Test unique challenge IDs
test("Generate unique challenge IDs", () => {
  const firstId = generateChallengeId();
  const secondId = generateChallengeId();

  assert.notEqual(firstId, secondId);
});

// Test OTP hashing
test("Hash OTP correctly", () => {
  const otp = "123456";

  const challengeId = generateChallengeId();

  const otpHash = hashOtp(otp, challengeId);

  assert.notEqual(otp, otpHash);
  assert.equal(otpHash.length, 64);

  assert.equal(hashOtp(otp, challengeId), otpHash);
});

// Test OTP comparison
test("Accept correct OTP and reject incorrect OTP", () => {
  const otp = "123456";

  const challengeId = generateChallengeId();

  const otpHash = hashOtp(otp, challengeId);

  assert.equal(compareOtp("123456", challengeId, otpHash), true);

  assert.equal(compareOtp("654321", challengeId, otpHash), false);

  assert.equal(compareOtp("123456", challengeId, "invalid-hash"), false);
});

// Prevent OTP reuse across different challenges
test("Different challenges produce different OTP hashes", () => {
  const otp = "123456";

  const firstId = generateChallengeId();
  const secondId = generateChallengeId();

  const firstHash = hashOtp(otp, firstId);
  const secondHash = hashOtp(otp, secondId);

  assert.notEqual(firstHash, secondHash);

  assert.equal(compareOtp(otp, secondId, firstHash), false);
});

// Test OTP expiry configuration
test("OTP expires after 5 minutes", () => {
  const before = Date.now();

  const expiresAt = getOtpExpiry();

  const after = Date.now();

  assert.equal(OTP_EXPIRY, 300000);

  assert.ok(expiresAt.getTime() >= before + OTP_EXPIRY);

  assert.ok(expiresAt.getTime() <= after + OTP_EXPIRY);
});

// Test resend cooldown
test("OTP resend cooldown is 60 seconds", () => {
  const before = Date.now();

  const resendAt = getOtpResendTime();

  const after = Date.now();

  assert.equal(OTP_RESEND_COOLDOWN, 60000);

  assert.ok(resendAt.getTime() >= before + OTP_RESEND_COOLDOWN);

  assert.ok(resendAt.getTime() <= after + OTP_RESEND_COOLDOWN);
});
