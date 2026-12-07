import test from "node:test";

import assert from "node:assert/strict";

import express from "express";

import { once } from "node:events";

import { randomUUID } from "node:crypto";

import {
  notificationPreferenceReadLimiter,
  notificationPreferenceUpdateLimiter,
} from "../src/middleware/rateLimit.middleware.js";

// Create an isolated rate limiter test server
const createTestServer = async (t) => {
  const app = express();

  // Simulate authenticated accounts for rate limiter testing
  app.use((req, res, next) => {
    req.auth = {
      userId: req.get("X-Test-User"),
    };

    next();
  });

  const sendSuccess = (req, res) => {
    return res.status(200).json({
      success: true,
    });
  };

  app.get(
    "/preferences",
    notificationPreferenceReadLimiter,
    sendSuccess,
  );

  app.patch(
    "/preferences",
    notificationPreferenceUpdateLimiter,
    sendSuccess,
  );

  app.post(
    "/preferences/reset",
    notificationPreferenceUpdateLimiter,
    sendSuccess,
  );

  const server = app.listen(0, "127.0.0.1");

  await once(server, "listening");

  t.after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });

      server.closeAllConnections();
    });
  });

  return `http://127.0.0.1:${server.address().port}`;
};

// Send an isolated authenticated test request
const sendRequest = async (
  baseUrl,
  path,
  method,
  userId,
) => {
  const response = await fetch(
    `${baseUrl}${path}`,
    {
      method,

      headers: {
        "X-Test-User": userId,
      },
    },
  );

  const body = await response.json();

  return {
    status: response.status,
    body,
  };
};

// Verify notification preference read rate limits
test("Limit notification preference reads per account", async (t) => {
  const baseUrl = await createTestServer(t);

  const userA = randomUUID();

  const userB = randomUUID();

  for (let i = 0; i < 60; i++) {
    const response = await sendRequest(
      baseUrl,
      "/preferences",
      "GET",
      userA,
    );

    assert.equal(response.status, 200);
  }

  const blocked = await sendRequest(
    baseUrl,
    "/preferences",
    "GET",
    userA,
  );

  assert.equal(blocked.status, 429);

  assert.equal(blocked.body.success, false);

  // Verify a separate account remains unaffected
  const otherAccount = await sendRequest(
    baseUrl,
    "/preferences",
    "GET",
    userB,
  );

  assert.equal(otherAccount.status, 200);

  // Verify write requests have an independent quota
  const update = await sendRequest(
    baseUrl,
    "/preferences",
    "PATCH",
    userA,
  );

  assert.equal(update.status, 200);
});

// Verify update and reset requests share the same quota
test("Share notification update and reset limits per account", async (t) => {
  const baseUrl = await createTestServer(t);

  const userA = randomUUID();

  const userB = randomUUID();

  // Consume part of the write quota through updates
  for (let i = 0; i < 19; i++) {
    const response = await sendRequest(
      baseUrl,
      "/preferences",
      "PATCH",
      userA,
    );

    assert.equal(response.status, 200);
  }

  // Consume the final available request through reset
  const reset = await sendRequest(
    baseUrl,
    "/preferences/reset",
    "POST",
    userA,
  );

  assert.equal(reset.status, 200);

  // Reject additional update requests
  const blockedUpdate = await sendRequest(
    baseUrl,
    "/preferences",
    "PATCH",
    userA,
  );

  assert.equal(blockedUpdate.status, 429);

  assert.equal(blockedUpdate.body.success, false);

  // Reject additional reset requests
  const blockedReset = await sendRequest(
    baseUrl,
    "/preferences/reset",
    "POST",
    userA,
  );

  assert.equal(blockedReset.status, 429);

  // Verify separate account write quota
  const otherAccount = await sendRequest(
    baseUrl,
    "/preferences",
    "PATCH",
    userB,
  );

  assert.equal(otherAccount.status, 200);

  // Verify read requests remain available
  const read = await sendRequest(
    baseUrl,
    "/preferences",
    "GET",
    userA,
  );

  assert.equal(read.status, 200);
});
