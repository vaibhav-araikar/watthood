import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import User from "../src/models/user.model.js";
import AuthSession from "../src/models/authSession.model.js";

import {
  logoutOtherSessions,
} from "../src/services/deviceSession.service.js";

const userId = "507f1f77bcf86cd799439011";

const currentSessionId = "507f1f77bcf86cd799439012";

// Create mocked database transaction
const mockDatabase = (t, options = {}) => {
  const session = {};

  const transaction = t.mock.method(
    mongoose.connection,
    "transaction",
    async (operation) => operation(session),
  );

  const userUpdate = t.mock.method(
    User,
    "updateOne",
    async () => ({
      modifiedCount: options.userCount ?? 1,
    }),
  );

  const currentSessionUpdate = t.mock.method(
    AuthSession,
    "updateOne",
    async () => ({
      modifiedCount: options.currentCount ?? 1,
    }),
  );

  const bulkUpdate = t.mock.method(
    AuthSession,
    "updateMany",
    async () => {
      if (options.error) {
        throw options.error;
      }

      return {
        modifiedCount: options.revokedCount ?? 2,
      };
    },
  );

  return {
    session,
    transaction,
    userUpdate,
    currentSessionUpdate,
    bulkUpdate,
  };
};

// Reject invalid authentication session ID
test("Reject invalid current session ID", async (t) => {
  const database = mockDatabase(t);

  const result = await logoutOtherSessions(
    userId,
    "invalid-id",
  );

  assert.equal(result, null);

  assert.equal(
    database.transaction.mock.callCount(),
    0,
  );
});

// Reject unavailable or unverified user
test("Reject unavailable account during bulk revocation", async (t) => {
  const database = mockDatabase(t, {
    userCount: 0,
  });

  const result = await logoutOtherSessions(
    userId,
    currentSessionId,
  );

  assert.equal(result, null);

  assert.equal(
    database.currentSessionUpdate.mock.callCount(),
    0,
  );

  assert.equal(
    database.bulkUpdate.mock.callCount(),
    0,
  );
});

// Prevent revocation using an inactive current session
test("Reject inactive current session during bulk revocation", async (t) => {
  const database = mockDatabase(t, {
    currentCount: 0,
  });

  const result = await logoutOtherSessions(
    userId,
    currentSessionId,
  );

  assert.equal(result, null);

  assert.equal(
    database.bulkUpdate.mock.callCount(),
    0,
  );
});

// Revoke other sessions without revoking current session
test("Revoke other sessions and preserve current session", async (t) => {
  const database = mockDatabase(t);

  const result = await logoutOtherSessions(
    userId,
    currentSessionId,
  );

  assert.equal(result, 2);

  assert.equal(
    database.transaction.mock.callCount(),
    1,
  );

  assert.equal(
    database.bulkUpdate.mock.callCount(),
    1,
  );

  const [userFilter, userUpdate, userOptions] =
    database.userUpdate.mock.calls[0].arguments;

  assert.equal(userFilter._id, userId);

  assert.equal(userFilter.accountStatus, "active");

  assert.deepEqual(
    userFilter.emailVerifiedAt,
    { $ne: null },
  );

  assert.deepEqual(userUpdate.$inc, {
    __v: 1,
  });

  assert.equal(
    userOptions.session,
    database.session,
  );

  const [currentFilter, currentUpdate, currentOptions] =
    database.currentSessionUpdate.mock.calls[0].arguments;

  assert.equal(currentFilter._id, currentSessionId);

  assert.equal(currentFilter.userId, userId);

  assert.equal(currentFilter.revokedAt, null);

  assert.ok(currentFilter.expiresAt.$gt instanceof Date);

  assert.deepEqual(currentUpdate.$inc, {
    __v: 1,
  });

  assert.equal(
    currentOptions.session,
    database.session,
  );

  const [filter, update, updateOptions] =
    database.bulkUpdate.mock.calls[0].arguments;

  // Verify session ownership protection
  assert.equal(filter.userId, userId);

  // Verify current session is excluded
  assert.deepEqual(filter._id, {
    $ne: currentSessionId,
  });

  // Verify only active sessions are affected
  assert.equal(filter.revokedAt, null);

  assert.ok(filter.expiresAt.$gt instanceof Date);

  // Verify session revocation fields
  assert.ok(update.$set.revokedAt instanceof Date);

  assert.equal(
    update.$set.revokeReason,
    "logout_all",
  );

  // Verify operations use the same transaction
  assert.equal(
    updateOptions.session,
    database.session,
  );

  assert.equal(updateOptions.runValidators, true);
});

// Return success when no other sessions exist
test("Handle zero other active sessions", async (t) => {
  mockDatabase(t, {
    revokedCount: 0,
  });

  const result = await logoutOtherSessions(
    userId,
    currentSessionId,
  );

  assert.equal(result, 0);
});

// Propagate unexpected database errors
test("Propagate bulk session revocation failure", async (t) => {
  mockDatabase(t, {
    error: new Error("Simulated database failure"),
  });

  await assert.rejects(
    () =>
      logoutOtherSessions(
        userId,
        currentSessionId,
      ),
    /Simulated database failure/,
  );
});
