import test from "node:test";
import assert from "node:assert/strict";

import {
  generateResetToken,
  isValidResetToken,
  hashResetToken,
  getResetTokenExpiry,
  RESET_TOKEN_EXPIRY,
} from "../src/utils/passwordReset.js";

import {
  forgotPasswordSchema,
  resetPasswordSchema,
} from "../src/validators/passwordReset.validator.js";

// Test reset token generation
test("Generate valid password reset token", () => {
  const token = generateResetToken();

  assert.equal(token.length, 64);

  assert.equal(isValidResetToken(token), true);

  assert.notEqual(token, generateResetToken());
});

// Test invalid token formats
test("Reject invalid password reset token", () => {
  assert.equal(isValidResetToken("invalid-token"), false);

  assert.equal(isValidResetToken(null), false);

  assert.throws(() => {
    hashResetToken("invalid-token");
  });
});

// Test reset token hashing
test("Hash password reset token correctly", () => {
  const token = generateResetToken();

  const tokenHash = hashResetToken(token);

  assert.notEqual(token, tokenHash);

  assert.equal(tokenHash.length, 64);

  assert.equal(hashResetToken(token), tokenHash);
});

// Test password reset token expiration
test("Password reset token expires after 15 minutes", () => {
  const before = Date.now();

  const expiresAt = getResetTokenExpiry();

  const after = Date.now();

  assert.equal(RESET_TOKEN_EXPIRY, 900000);

  assert.ok(expiresAt.getTime() >= before + RESET_TOKEN_EXPIRY);

  assert.ok(expiresAt.getTime() <= after + RESET_TOKEN_EXPIRY);
});

// Test forgot password validation
test("Validate forgot password email", () => {
  const validResult = forgotPasswordSchema.safeParse({
    email: "TEST@example.com",
  });

  assert.equal(validResult.success, true);

  assert.equal(validResult.data.email, "test@example.com");

  const invalidResult = forgotPasswordSchema.safeParse({
    email: "invalid-email",
  });

  assert.equal(invalidResult.success, false);
});

// Test valid password reset request
test("Accept valid password reset request", () => {
  const result = resetPasswordSchema.safeParse({
    token: generateResetToken(),
    newPassword: "NewExamplePassword@123",
    confirmPassword: "NewExamplePassword@123",
  });

  assert.equal(result.success, true);
});

// Test password mismatch
test("Reject mismatched reset passwords", () => {
  const result = resetPasswordSchema.safeParse({
    token: generateResetToken(),
    newPassword: "NewExamplePassword@123",
    confirmPassword: "DifferentPassword@123",
  });

  assert.equal(result.success, false);
});

// Test invalid password lengths
test("Reject invalid reset password lengths", () => {
  for (const password of ["123", "a".repeat(73), "😀".repeat(19)]) {
    const result = resetPasswordSchema.safeParse({
      token: generateResetToken(),
      newPassword: password,
      confirmPassword: password,
    });

    assert.equal(result.success, false);
  }
});
