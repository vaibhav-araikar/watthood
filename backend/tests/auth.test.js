import test from "node:test";
import assert from "node:assert/strict";

import { registerSchema } from "../src/validators/auth.validator.js";

import { hashPassword, comparePassword } from "../src/utils/password.js";

const validUser = {
  name: "Test User",
  email: "test@example.com",
  phone: "+919876543210",
  password: "ExamplePassword@123",
};

// Test valid registration data
test("Accept valid registration data", () => {
  const result = registerSchema.safeParse(validUser);

  assert.equal(result.success, true);
});

// Test invalid email
test("Reject invalid email", () => {
  const result = registerSchema.safeParse({
    ...validUser,
    email: "invalid-email",
  });

  assert.equal(result.success, false);
});

// Test invalid phone
test("Reject invalid mobile number", () => {
  const result = registerSchema.safeParse({
    ...validUser,
    phone: "12345",
  });

  assert.equal(result.success, false);
});

// Test weak password
test("Reject short password", () => {
  const result = registerSchema.safeParse({
    ...validUser,
    password: "123",
  });

  assert.equal(result.success, false);
});

// Test password byte limit
test("Reject passwords exceeding 72 bytes", () => {
  const result = registerSchema.safeParse({
    ...validUser,
    password: "é".repeat(40),
  });

  assert.equal(result.success, false);
});

// Prevent unauthorized role assignment
test("Reject role injection", () => {
  const result = registerSchema.safeParse({
    ...validUser,
    role: "verified_host",
  });

  assert.equal(result.success, false);
});

// Test password hashing and comparison
test("Hash and verify password correctly", async () => {
  const password = validUser.password;

  const passwordHash = await hashPassword(password);

  assert.notEqual(passwordHash, password);

  assert.equal(await comparePassword(password, passwordHash), true);

  assert.equal(await comparePassword("WrongPassword", passwordHash), false);
});
