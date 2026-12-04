import test from "node:test";
import assert from "node:assert/strict";

import jwt from "jsonwebtoken";

import { loginSchema } from "../src/validators/auth.validator.js";

import { generateAccessToken, verifyAccessToken } from "../src/utils/jwt.js";

// Test-only JWT secret
process.env.JWT_ACCESS_SECRET = "a".repeat(64);

const userId = "6b113e48bc57652ac0d58fd7";
const sessionId = "6b113e48bc57652ac0d58fd8";

// Test email login
test("Accept email login", () => {
  const result = loginSchema.safeParse({
    identifier: "test@example.com",
    password: "ExamplePassword@123",
  });

  assert.equal(result.success, true);
});

// Test mobile login
test("Accept mobile login", () => {
  const result = loginSchema.safeParse({
    identifier: "+919876543210",
    password: "ExamplePassword@123",
  });

  assert.equal(result.success, true);
});

// Test invalid identifier
test("Reject invalid login identifier", () => {
  const result = loginSchema.safeParse({
    identifier: "invalid-user",
    password: "ExamplePassword@123",
  });

  assert.equal(result.success, false);
});

// Test restricted token generation
test("Generate and verify restricted JWT", () => {
  const token = generateAccessToken(userId, false, sessionId);

  const payload = verifyAccessToken(token);

  assert.equal(payload.sub, userId);
  assert.equal(payload.sid, sessionId);
  assert.equal(payload.scope, "verification");
  assert.equal(payload.exp - payload.iat, 900);
});

// Test invalid JWT signature
test("Reject JWT with invalid signature", () => {
  const token = jwt.sign(
    {
      purpose: "access",
      scope: "account",
      sid: sessionId,
    },
    Buffer.from("b".repeat(64), "hex"),
    {
      algorithm: "HS256",
      subject: userId,
      issuer: "watthood-backend",
      audience: "watthood-users",
      expiresIn: 900,
    },
  );

  assert.throws(() => verifyAccessToken(token), {
    name: "JsonWebTokenError",
    message: "invalid signature",
  });
});

// Test expired token
test("Reject expired JWT", () => {
  const token = jwt.sign(
    {
      purpose: "access",
      scope: "account",
      sid: sessionId,
    },
    Buffer.from(process.env.JWT_ACCESS_SECRET, "hex"),
    {
      algorithm: "HS256",
      subject: userId,
      issuer: "watthood-backend",
      audience: "watthood-users",
      expiresIn: -1,
    },
  );

  assert.throws(() => verifyAccessToken(token), {
    name: "TokenExpiredError",
  });
});

// Reject tokens without a session ID
test("Reject JWT without session ID", () => {
  assert.throws(() => {
    generateAccessToken(userId, false);
  }, /Invalid session ID/);

  const token = jwt.sign(
    {
      purpose: "access",
      scope: "account",
    },
    Buffer.from(process.env.JWT_ACCESS_SECRET, "hex"),
    {
      algorithm: "HS256",
      subject: userId,
      issuer: "watthood-backend",
      audience: "watthood-users",
      expiresIn: 900,
    },
  );

  assert.throws(() => verifyAccessToken(token), /Invalid access token/);
});
