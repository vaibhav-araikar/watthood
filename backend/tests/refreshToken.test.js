import test from "node:test";
import assert from "node:assert/strict";

import {
  generateRefreshToken,
  getSessionId,
  hashRefreshToken,
  getRefreshTokenExpiry,
  REFRESH_TOKEN_EXPIRY,
} from "../src/utils/refreshToken.js";

const sessionId = "6b113e48bc57652ac0d58fd7";

// Test refresh token generation
test("Generate valid refresh token", () => {
  const token = generateRefreshToken(sessionId);

  assert.equal(token.length, 89);

  assert.equal(getSessionId(token), sessionId);
});

// Test token randomness
test("Generate unique refresh tokens", () => {
  const firstToken = generateRefreshToken(sessionId);

  const secondToken = generateRefreshToken(sessionId);

  assert.notEqual(firstToken, secondToken);
});

// Test refresh token hashing
test("Hash refresh token correctly", () => {
  const token = generateRefreshToken(sessionId);

  const tokenHash = hashRefreshToken(token);

  assert.notEqual(token, tokenHash);

  assert.equal(tokenHash.length, 64);

  assert.equal(hashRefreshToken(token), tokenHash);
});

// Test invalid refresh tokens
test("Reject invalid refresh tokens", () => {
  assert.equal(getSessionId("invalid-token"), null);

  assert.equal(getSessionId(null), null);

  assert.throws(() => {
    hashRefreshToken("invalid-token");
  });

  assert.throws(() => {
    generateRefreshToken("invalid-id");
  });
});

// Test 30-day session expiry
test("Refresh session expires after 30 days", () => {
  const before = Date.now();

  const expiresAt = getRefreshTokenExpiry();

  const after = Date.now();

  assert.ok(expiresAt.getTime() >= before + REFRESH_TOKEN_EXPIRY);

  assert.ok(expiresAt.getTime() <= after + REFRESH_TOKEN_EXPIRY);
});
