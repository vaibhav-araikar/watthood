import test from "node:test";
import assert from "node:assert/strict";

import AuthSession from "../src/models/authSession.model.js";

import { logout } from "../src/controllers/deviceSession.controller.js";

import { refresh } from "../src/controllers/auth.controller.js";

import {
  generateRefreshToken,
  hashRefreshToken,
} from "../src/utils/refreshToken.js";

import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookieForSession,
} from "../src/utils/cookies.js";

const SESSION_ID = "507f1f77bcf86cd799439011";

const OTHER_SESSION_ID = "507f1f77bcf86cd799439012";

// Create independent mock HTTP requests and responses
const executeController = async (
  controller,
  body,
  refreshToken,
) => {
  const result = {
    statusCode: 200,
    body: null,
    headers: {},
    clearedCookies: [],
    storedCookies: [],
  };

  const req = {
    body,

    cookies: refreshToken
      ? {
          [REFRESH_COOKIE_NAME]: refreshToken,
        }
      : {},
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

    cookie(name, value, options) {
      result.storedCookies.push({
        name,
        value,
        options,
      });

      return this;
    },
  };

  await controller(req, res, (error) => {
    throw error;
  });

  return result;
};

// Reject stale logout without touching the database
test("Reject mismatched logout and preserve newer session", async (t) => {
  const database = t.mock.method(
    AuthSession,
    "updateOne",
    async () => {
      throw new Error("Unexpected database operation");
    },
  );

  const result = await executeController(
    logout,
    {
      expectedSessionId: SESSION_ID,
    },
    generateRefreshToken(OTHER_SESSION_ID),
  );

  assert.equal(result.statusCode, 409);

  assert.equal(result.body.code, "SESSION_MISMATCH");

  assert.equal(result.clearedCookies.length, 0);

  assert.equal(database.mock.callCount(), 0);
});

// Reject malformed refresh cookies without revoking a session
test("Reject malformed logout refresh cookie", async (t) => {
  const database = t.mock.method(
    AuthSession,
    "updateOne",
    async () => {
      throw new Error("Unexpected database operation");
    },
  );

  const result = await executeController(
    logout,
    {
      expectedSessionId: SESSION_ID,
    },
    "invalid-refresh-token",
  );

  assert.equal(result.statusCode, 409);

  assert.equal(result.clearedCookies.length, 0);

  assert.equal(database.mock.callCount(), 0);
});

// Revoke only the matching session
test("Revoke matching logout session and clear cookie", async (t) => {
  const refreshToken = generateRefreshToken(SESSION_ID);

  const database = t.mock.method(
    AuthSession,
    "updateOne",
    async () => ({
      matchedCount: 1,
      modifiedCount: 1,
    }),
  );

  const result = await executeController(
    logout,
    {
      expectedSessionId: SESSION_ID,
    },
    refreshToken,
  );

  assert.equal(result.statusCode, 200);

  assert.equal(result.body.success, true);

  assert.equal(result.clearedCookies.length, 1);

  assert.equal(
    result.clearedCookies[0].name,
    REFRESH_COOKIE_NAME,
  );

  assert.equal(database.mock.callCount(), 1);

  const [filter] = database.mock.calls[0].arguments;

  assert.equal(String(filter._id), SESSION_ID);

  assert.deepEqual(filter.$or, [
    {
      refreshTokenHash: hashRefreshToken(refreshToken),
    },
    {
      usedTokenHashes: hashRefreshToken(refreshToken),
    },
  ]);
});

// Verify the session-specific cookie cleanup helper
test("Clear cookie belonging to expected session", () => {
  let cleared = 0;

  const result = clearRefreshCookieForSession(
    {
      cookies: {
        [REFRESH_COOKIE_NAME]:
          generateRefreshToken(SESSION_ID),
      },
    },
    {
      clearCookie(name) {
        assert.equal(name, REFRESH_COOKIE_NAME);

        cleared++;
      },
    },
    SESSION_ID,
  );

  assert.equal(result, true);

  assert.equal(cleared, 1);
});

// Preserve cookies associated with another session
test("Preserve cookie belonging to different session", () => {
  const result = clearRefreshCookieForSession(
    {
      cookies: {
        [REFRESH_COOKIE_NAME]:
          generateRefreshToken(OTHER_SESSION_ID),
      },
    },
    {
      clearCookie() {
        assert.fail(
          "Another session's cookie must not be cleared",
        );
      },
    },
    SESSION_ID,
  );

  assert.equal(result, false);
});

// Handle missing cookies without errors
test("Handle missing session cookie safely", () => {
  const result = clearRefreshCookieForSession(
    {
      cookies: {},
    },
    {
      clearCookie() {
        assert.fail("Unexpected cookie removal");
      },
    },
    SESSION_ID,
  );

  assert.equal(result, false);
});

// Prevent stale refresh requests from rotating newer cookies
test("Reject stale session refresh without replacing cookie", async () => {
  const result = await executeController(
    refresh,
    {
      expectedSessionId: SESSION_ID,
    },
    generateRefreshToken(OTHER_SESSION_ID),
  );

  assert.equal(result.statusCode, 409);

  assert.equal(result.body.code, "SESSION_MISMATCH");

  assert.equal(result.storedCookies.length, 0);

  assert.equal(result.clearedCookies.length, 0);

  assert.equal(
    result.headers["Cache-Control"],
    "no-store",
  );
});

// Reject invalid session identities before refreshing
test("Reject invalid expected refresh session identity", async () => {
  const result = await executeController(
    refresh,
    {
      expectedSessionId: "invalid-session",
    },
    generateRefreshToken(OTHER_SESSION_ID),
  );

  assert.equal(result.statusCode, 400);

  assert.equal(result.body.success, false);

  assert.equal(result.storedCookies.length, 0);

  assert.equal(result.clearedCookies.length, 0);
});
