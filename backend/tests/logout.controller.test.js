import test from "node:test";
import assert from "node:assert/strict";

import { logout } from "../src/controllers/deviceSession.controller.js";

import {
  REFRESH_COOKIE_NAME,
} from "../src/utils/cookies.js";

const SESSION_ID = "507f1f77bcf86cd799439011";

// Create a mock request and response
const executeLogout = async (body, refreshToken) => {
  const req = {
    body,
    cookies: {},
  };

  if (refreshToken !== undefined) {
    req.cookies[REFRESH_COOKIE_NAME] = refreshToken;
  }

  const result = {
    statusCode: 200,
    headers: {},
    body: null,
    clearedCookies: [],
    error: null,
  };

  const res = {
    set(name, value) {
      result.headers[name] = value;
      return this;
    },

    status(code) {
      result.statusCode = code;
      return this;
    },

    json(body) {
      result.body = body;
      return this;
    },

    clearCookie(name, options) {
      result.clearedCookies.push({
        name,
        options,
      });

      return this;
    },
  };

  await logout(req, res, (error) => {
    result.error = error;
  });

  assert.equal(result.error, null);

  return result;
};

// Reject logout requests without a session identity
test("Reject logout without expected session identity", async () => {
  const result = await executeLogout({});

  assert.equal(result.statusCode, 400);
  assert.equal(result.body.success, false);
  assert.equal(result.clearedCookies.length, 0);
});

// Reject invalid session identity formats
test("Reject invalid logout session identity", async () => {
  const result = await executeLogout({
    expectedSessionId: "invalid-session",
  });

  assert.equal(result.statusCode, 400);
  assert.equal(result.body.success, false);
  assert.equal(result.clearedCookies.length, 0);
});

// Reject non-string session identities
test("Reject non-string logout session identity", async () => {
  const result = await executeLogout({
    expectedSessionId: 123456,
  });

  assert.equal(result.statusCode, 400);
  assert.equal(result.clearedCookies.length, 0);
});

// Reject missing request body
test("Reject logout without request body", async () => {
  const result = await executeLogout(undefined);

  assert.equal(result.statusCode, 400);
  assert.equal(result.clearedCookies.length, 0);
});

// Reject object-based session identities
test("Reject object-based logout session identity", async () => {
  const result = await executeLogout({
    expectedSessionId: {
      id: SESSION_ID,
    },
  });

  assert.equal(result.statusCode, 400);
  assert.equal(result.clearedCookies.length, 0);
});

// Allow repeated logout when the cookie is absent
test("Allow logout when refresh cookie is absent", async () => {
  const result = await executeLogout({
    expectedSessionId: SESSION_ID,
  });

  assert.equal(result.statusCode, 200);
  assert.equal(result.body.success, true);
  assert.equal(result.clearedCookies.length, 0);
});

// Preserve cookies when session validation fails
test("Do not clear refresh cookie for invalid logout request", async () => {
  const result = await executeLogout(
    {},
    "existing-refresh-cookie",
  );

  assert.equal(result.statusCode, 400);
  assert.equal(result.clearedCookies.length, 0);
});

// Prevent authentication response caching
test("Disable caching for rejected logout responses", async () => {
  const result = await executeLogout({});

  assert.equal(
    result.headers["Cache-Control"],
    "no-store",
  );
});

// Prevent successful logout response caching
test("Disable caching for successful logout responses", async () => {
  const result = await executeLogout({
    expectedSessionId: SESSION_ID,
  });

  assert.equal(result.statusCode, 200);

  assert.equal(
    result.headers["Cache-Control"],
    "no-store",
  );
});
