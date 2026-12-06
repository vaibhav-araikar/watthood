import test from "node:test";

import assert from "node:assert/strict";

import {
  changePasswordSchema,
} from "../src/validators/changePassword.validator.js";

const validData = {
  currentPassword: "ExampleOldPassword123!",
  newPassword: "ExampleNewPassword456!",
  confirmPassword: "ExampleNewPassword456!",
};

// Accept valid password change request
test("Accept valid password change request", () => {
  const result =
    changePasswordSchema.safeParse(validData);

  assert.equal(result.success, true);
});

// Reject missing current password
test("Reject missing current password", () => {
  const { currentPassword, ...data } = validData;

  const result =
    changePasswordSchema.safeParse(data);

  assert.equal(result.success, false);
});

// Reject empty current password
test("Reject empty current password", () => {
  const result = changePasswordSchema.safeParse({
    ...validData,
    currentPassword: "",
  });

  assert.equal(result.success, false);
});

// Reject short new password
test("Reject short new password", () => {
  const result = changePasswordSchema.safeParse({
    ...validData,
    newPassword: "abc",
    confirmPassword: "abc",
  });

  assert.equal(result.success, false);
});

// Reject mismatched new passwords
test("Reject mismatched new passwords", () => {
  const result = changePasswordSchema.safeParse({
    ...validData,
    confirmPassword: "DifferentPassword789!",
  });

  assert.equal(result.success, false);
});

// Reject reuse of current password
test("Reject reuse of current password", () => {
  const result = changePasswordSchema.safeParse({
    ...validData,
    newPassword: validData.currentPassword,
    confirmPassword: validData.currentPassword,
  });

  assert.equal(result.success, false);
});

// Reject current password exceeding bcrypt limit
test("Reject current password exceeding 72 bytes", () => {
  const result = changePasswordSchema.safeParse({
    ...validData,
    currentPassword: "A".repeat(73),
  });

  assert.equal(result.success, false);
});

// Reject new password exceeding bcrypt limit
test("Reject new password exceeding 72 bytes", () => {
  const password = "A".repeat(73);

  const result = changePasswordSchema.safeParse({
    ...validData,
    newPassword: password,
    confirmPassword: password,
  });

  assert.equal(result.success, false);
});

// Validate UTF-8 byte length
test("Reject multibyte password exceeding 72 bytes", () => {
  const password = "é".repeat(37);

  const result = changePasswordSchema.safeParse({
    ...validData,
    newPassword: password,
    confirmPassword: password,
  });

  assert.equal(result.success, false);
});

// Reject invalid password data type
test("Reject invalid password data type", () => {
  const result = changePasswordSchema.safeParse({
    ...validData,
    currentPassword: 12345678,
  });

  assert.equal(result.success, false);
});

// Reject missing confirmation password
test("Reject missing confirmation password", () => {
  const { confirmPassword, ...data } = validData;

  const result =
    changePasswordSchema.safeParse(data);

  assert.equal(result.success, false);
});

// Reject unauthorized fields
test("Reject unauthorized password change fields", () => {
  const result = changePasswordSchema.safeParse({
    ...validData,
    role: "admin",
    userId: "another-user",
  });

  assert.equal(result.success, false);
});

// Preserve password whitespace
test("Preserve current password whitespace", () => {
  const password = " ExampleOldPassword123! ";

  const result = changePasswordSchema.safeParse({
    ...validData,
    currentPassword: password,
  });

  assert.equal(result.success, true);
  assert.equal(
    result.data.currentPassword,
    password,
  );
});
