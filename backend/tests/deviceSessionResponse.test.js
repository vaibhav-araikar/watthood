import test from "node:test";
import assert from "node:assert/strict";

import {
  formatSession,
} from "../src/services/deviceSession.service.js";

const sessionId = "507f1f77bcf86cd799439011";

const otherSessionId = "507f1f77bcf86cd799439012";

// Create sample authentication session
const createSampleSession = () => ({
  _id: sessionId,

  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",

  createdAt: new Date(),

  lastUsedAt: new Date(),

  expiresAt: new Date(Date.now() + 3600000),

  refreshTokenHash: "private-refresh-token-hash",

  usedTokenHashes: ["private-used-token-hash"],
});

// Verify device information is included in session response
test("Include parsed device information in session response", () => {
  const session = createSampleSession();

  const result = formatSession(session, sessionId);

  assert.deepEqual(result.device, {
    browser: "Chrome",
    os: "Windows",
    deviceType: "desktop",
  });

  assert.equal(result.isCurrent, true);
});

// Identify another active authentication session
test("Return device information for other sessions", () => {
  const session = createSampleSession();

  const result = formatSession(session, otherSessionId);

  assert.equal(result.isCurrent, false);

  assert.equal(result.device.browser, "Chrome");

  assert.equal(result.device.os, "Windows");
});

// Ensure missing device information is handled safely
test("Handle session without User-Agent information", () => {
  const session = createSampleSession();

  session.userAgent = null;

  const result = formatSession(session, sessionId);

  assert.deepEqual(result.device, {
    browser: "Unknown",
    os: "Unknown",
    deviceType: "unknown",
  });
});

// Never expose private authentication credentials
test("Exclude private token hashes from enriched session response", () => {
  const session = createSampleSession();

  const result = formatSession(session, sessionId);

  assert.equal(
    Object.hasOwn(result, "refreshTokenHash"),
    false,
  );

  assert.equal(
    Object.hasOwn(result, "usedTokenHashes"),
    false,
  );

  const serialized = JSON.stringify(result);

  assert.equal(
    serialized.includes("private-refresh-token-hash"),
    false,
  );

  assert.equal(
    serialized.includes("private-used-token-hash"),
    false,
  );
});

// Preserve existing session timestamps
test("Preserve authentication session timestamps", () => {
  const session = createSampleSession();

  const result = formatSession(session, sessionId);

  assert.deepEqual(result.createdAt, session.createdAt);

  assert.deepEqual(result.lastUsedAt, session.lastUsedAt);

  assert.deepEqual(result.expiresAt, session.expiresAt);
});
