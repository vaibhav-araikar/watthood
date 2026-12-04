import test from "node:test";
import assert from "node:assert/strict";

import {
  requireRoles,
  requireVerifiedAccount,
} from "../src/middleware/auth.middleware.js";

import { getPermissions } from "../src/utils/permissions.js";

// Create a test user
const createUser = (role = "driver") => ({
  role,
  accountStatus: "active",
  emailVerifiedAt: new Date(),
  phoneVerifiedAt: new Date(),
});

// Create mock Express request and response
const runMiddleware = (middleware, req) => {
  const result = {
    statusCode: 200,
    nextCalled: false,
    body: null,
  };

  const res = {
    status(code) {
      result.statusCode = code;
      return this;
    },

    json(body) {
      result.body = body;
      return this;
    },
  };

  const next = () => {
    result.nextCalled = true;
  };

  middleware(req, res, next);

  return result;
};

// Test verified account access
test("Allow fully verified account", () => {
  const result = runMiddleware(requireVerifiedAccount, {
    user: createUser(),
    auth: { scope: "account" },
  });

  assert.equal(result.nextCalled, true);
});

// Test restricted token scope
test("Reject verification-only token", () => {
  const result = runMiddleware(requireVerifiedAccount, {
    user: createUser(),
    auth: { scope: "verification" },
  });

  assert.equal(result.statusCode, 403);
  assert.equal(result.nextCalled, false);
});

// Test incomplete account verification
test("Reject partially verified accounts", () => {
  for (const field of ["emailVerifiedAt", "phoneVerifiedAt"]) {
    const user = createUser();

    user[field] = null;

    const result = runMiddleware(requireVerifiedAccount, {
      user,
      auth: { scope: "account" },
    });

    assert.equal(result.statusCode, 403);
    assert.equal(result.nextCalled, false);
  }
});

// Test verified host authorization
test("Allow verified host role", () => {
  const result = runMiddleware(requireRoles("verified_host"), {
    user: createUser("verified_host"),
    auth: { scope: "account" },
  });

  assert.equal(result.nextCalled, true);
});

// Test unauthorized user roles
test("Reject driver and pending host from host-only route", () => {
  for (const role of ["driver", "pending_host"]) {
    const result = runMiddleware(requireRoles("verified_host"), {
      user: createUser(role),
      auth: { scope: "account" },
    });

    assert.equal(result.statusCode, 403);
    assert.equal(result.nextCalled, false);
  }
});

// Test missing authentication
test("Reject unauthenticated role access", () => {
  const result = runMiddleware(requireRoles("driver"), {});

  assert.equal(result.statusCode, 401);
  assert.equal(result.nextCalled, false);
});

// Test invalid role configuration
test("Reject invalid role configuration", () => {
  assert.throws(() => requireRoles());

  assert.throws(() => requireRoles("admin"));
});

// Test permissions for each role
test("Return correct permissions for user roles", () => {
  const driver = getPermissions(createUser("driver"));

  const pendingHost = getPermissions(createUser("pending_host"));

  const verifiedHost = getPermissions(createUser("verified_host"));

  assert.equal(driver.canBookCharging, true);
  assert.equal(driver.canApplyAsHost, true);
  assert.equal(driver.canManageChargers, false);

  assert.equal(pendingHost.canViewHostApplication, true);
  assert.equal(pendingHost.canManageChargers, false);

  assert.equal(verifiedHost.canManageChargers, true);
  assert.equal(verifiedHost.canAcceptBookings, true);
  assert.equal(verifiedHost.canBookCharging, true);
});

// Test permissions for unavailable accounts
test("Deny permissions for unverified, suspended and unknown roles", () => {
  const users = [
    {
      ...createUser(),
      phoneVerifiedAt: null,
    },
    {
      ...createUser("verified_host"),
      accountStatus: "suspended",
    },
    createUser("unknown_role"),
  ];

  for (const user of users) {
    const permissions = getPermissions(user);

    assert.ok(
      Object.values(permissions).every((permission) => permission === false),
    );
  }
});
