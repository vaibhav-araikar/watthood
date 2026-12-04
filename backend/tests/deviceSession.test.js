import test from "node:test";
import assert from "node:assert/strict";

import {
  isValidSessionId,
  formatSession,
} from "../src/services/deviceSession.service.js";

const sessionId = "6b113e48bc57652ac0d58fd8";

const anotherSessionId = "6b113e48bc57652ac0d58fd9";

// Create sample authentication session
const createSampleSession = () => ({
  _id: sessionId,

  userAgent: "Test Browser",

  createdAt: new Date(),

  lastUsedAt: new Date(),

  expiresAt: new Date(Date.now() + 86400000),

  refreshTokenHash: "private-token-hash",

  usedTokenHashes: ["private-old-token-hash"],
});

// Test valid session ID
test("Accept valid session ID", () => {
  assert.equal(isValidSessionId(sessionId), true);
});

// Test invalid session IDs
test("Reject invalid session IDs", () => {
  for (const value of [
    null,
    undefined,
    "invalid-session",
    "123456",
    "z".repeat(24),
    123456,
  ]) {
    assert.equal(isValidSessionId(value), false);
  }
});

// Test current session identification
test("Identify current authentication session", () => {
  const session = createSampleSession();

  const result = formatSession(session, sessionId);

  assert.equal(result.id, sessionId);
  assert.equal(result.isCurrent, true);
});

// Test another authentication session
test("Identify other authentication sessions", () => {
  const session = createSampleSession();

  const result = formatSession(session, anotherSessionId);

  assert.equal(result.isCurrent, false);
});

// Prevent sensitive session information exposure
test("Never expose refresh token hashes", () => {
  const result = formatSession(createSampleSession(), sessionId);

  assert.equal(Object.hasOwn(result, "refreshTokenHash"), false);

  assert.equal(Object.hasOwn(result, "usedTokenHashes"), false);
});
