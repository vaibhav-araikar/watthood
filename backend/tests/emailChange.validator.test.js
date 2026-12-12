import test from "node:test";
import assert from "node:assert/strict";
import { requestEmailChangeSchema, verifyEmailChangeSchema } from "../src/validators/emailChange.validator.js";
const request = { newEmail: " New@EXAMPLE.com ", currentPassword: "SomePassword!" };
const verification = { challengeId: "550e8400-e29b-41d4-a716-446655440000", currentEmailOtp: "012345", newEmailOtp: "654321" };
test("Normalize new email without changing password", () => {
  assert.deepEqual(requestEmailChangeSchema.parse(request), { ...request, newEmail: "new@example.com" });
});
test("Reject invalid new emails", () => {
  for (const newEmail of ["bad", "a@b", "a@b.com,c@d.com"]) assert.equal(requestEmailChangeSchema.safeParse({ ...request, newEmail }).success, false);
});
test("Require current password within bcrypt byte limit", () => {
  for (const currentPassword of ["", "é".repeat(37), null]) assert.equal(requestEmailChangeSchema.safeParse({ ...request, currentPassword }).success, false);
});
test("Reject injected email change request fields", () => {
  for (const field of ["userId", "role", "oldEmail", "emailVerifiedAt"]) assert.equal(requestEmailChangeSchema.safeParse({ ...request, [field]: "injected" }).success, false);
});
test("Accept two six digit codes including leading zero", () => assert.equal(verifyEmailChangeSchema.safeParse(verification).success, true));
test("Reject malformed challenge IDs", () => assert.equal(verifyEmailChangeSchema.safeParse({ ...verification, challengeId: "invalid" }).success, false));
test("Reject missing or invalid codes", () => {
  for (const key of ["currentEmailOtp", "newEmailOtp"]) for (const value of [undefined, 123456, "12345", "abcdef"]) assert.equal(verifyEmailChangeSchema.safeParse({ ...verification, [key]: value }).success, false);
});
test("Reject verification role and email injection", () => {
  for (const field of ["email", "newEmail", "role", "sessionId"]) assert.equal(verifyEmailChangeSchema.safeParse({ ...verification, [field]: "injected" }).success, false);
});
