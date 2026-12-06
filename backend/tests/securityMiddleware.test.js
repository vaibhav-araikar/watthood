import test from "node:test";

import assert from "node:assert/strict";

import { once } from "node:events";

import express from "express";

import { requireTrustedOrigin } from "../src/middleware/csrf.middleware.js";

import {
  forgotPasswordLimiter,
  otpRequestLimiter,
} from "../src/middleware/rateLimit.middleware.js";

// Start an isolated HTTP test server
const startTestServer = async (app, t) => {
  const server = app.listen(0, "127.0.0.1");

  await once(server, "listening");

  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve);
    });
  });

  const { port } = server.address();

  return `http://127.0.0.1:${port}`;
};

// Test trusted origin protection
test("Allow trusted origin and reject unauthorized origins", async (t) => {
  const previousOrigins = process.env.CORS_ORIGINS;

  process.env.CORS_ORIGINS = "http://localhost:5173,http://localhost:5174";

  // Restore previous environment configuration
  t.after(() => {
    if (previousOrigins === undefined) {
      delete process.env.CORS_ORIGINS;
    } else {
      process.env.CORS_ORIGINS = previousOrigins;
    }
  });

  const app = express();

  app.post("/protected", requireTrustedOrigin, (req, res) => {
    res.status(200).json({ success: true });
  });

  const baseUrl = await startTestServer(app, t);

  // Request from trusted origin
  const trustedResponse = await fetch(`${baseUrl}/protected`, {
    method: "POST",

    headers: {
      Origin: "http://localhost:5173",
    },
  });

  assert.equal(trustedResponse.status, 200);

  // Request from untrusted origin
  const untrustedResponse = await fetch(`${baseUrl}/protected`, {
    method: "POST",

    headers: {
      Origin: "https://untrusted.example",
    },
  });

  assert.equal(untrustedResponse.status, 403);

  // Request without origin
  const missingOriginResponse = await fetch(`${baseUrl}/protected`, {
    method: "POST",
  });

  assert.equal(missingOriginResponse.status, 403);

  // Reject origins that only partially match
  const partialOriginResponse = await fetch(`${baseUrl}/protected`, {
    method: "POST",

    headers: {
      Origin: "http://localhost:51730",
    },
  });

  assert.equal(partialOriginResponse.status, 403);
});

// Test forgot password rate limiting
test("Reject password recovery requests after rate limit", async (t) => {
  const app = express();

  app.post("/forgot-password", forgotPasswordLimiter, (req, res) => {
    res.status(200).json({ success: true });
  });

  const baseUrl = await startTestServer(app, t);

  // Allow the first five requests
  for (let i = 0; i < 5; i++) {
    const response = await fetch(`${baseUrl}/forgot-password`, {
      method: "POST",
    });

    assert.equal(response.status, 200);
  }

  // Reject the sixth request
  const blockedResponse = await fetch(`${baseUrl}/forgot-password`, {
    method: "POST",
  });

  assert.equal(blockedResponse.status, 429);

  const data = await blockedResponse.json();

  assert.equal(data.success, false);
});

// Test account-based OTP rate limiting
test("OTP rate limits are isolated between user accounts", async (t) => {
  const app = express();

  app.post(
    "/otp",

    // Simulate authenticated users only inside this test
    (req, res, next) => {
      req.auth = {
        userId: req.get("X-Test-User"),
      };

      next();
    },

    otpRequestLimiter,

    (req, res) => {
      res.status(200).json({ success: true });
    },
  );

  const baseUrl = await startTestServer(app, t);

  const sendRequest = async (userId) => {
    return await fetch(`${baseUrl}/otp`, {
      method: "POST",

      headers: {
        "X-Test-User": userId,
      },
    });
  };

  // Allow ten requests for the first account
  for (let i = 0; i < 10; i++) {
    const response = await sendRequest("test-user-one");

    assert.equal(response.status, 200);
  }

  // Reject additional requests for the first account
  const blockedResponse = await sendRequest("test-user-one");

  assert.equal(blockedResponse.status, 429);

  // Ensure another account is not affected
  const secondUserResponse = await sendRequest("test-user-two");

  assert.equal(secondUserResponse.status, 200);
});
