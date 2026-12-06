import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import User from "../src/models/user.model.js";
import AuthSession from "../src/models/authSession.model.js";
import PasswordReset from "../src/models/passwordReset.model.js";
import OtpChallenge from "../src/models/otpChallenge.model.js";

import {
  hashPassword,
  comparePassword,
} from "../src/utils/password.js";

import {
  changeUserPassword,
} from "../src/services/changePassword.service.js";

const userId = new mongoose.Types.ObjectId().toString();

const sessionId = new mongoose.Types.ObjectId().toString();

const currentPassword = "ExampleOldPassword123!";
const newPassword = "ExampleNewPassword456!";

const originalHash = await hashPassword(currentPassword);

const validData = {
  userId,
  sessionId,
  currentPassword,
  newPassword,
};

// Prepare isolated database mocks for each test
const setup = (t, options = {}) => {
  const dbSession = {};

  const state = {
    sessionChecks: 0,
    transactions: 0,
    operations: [],
    savedHash: null,
  };

  // Mock authentication session lookup
  t.mock.method(AuthSession, "exists", (filter) => {
    state.sessionChecks++;

    assert.equal(filter._id, sessionId);
    assert.equal(filter.userId, userId);
    assert.equal(filter.revokedAt, null);

    if (state.sessionChecks === 1) {
      return Promise.resolve(
        options.activeSession === false
          ? null
          : { _id: sessionId },
      );
    }

    return {
      session: async (session) => {
        assert.equal(session, dbSession);

        return options.transactionSession === false
          ? null
          : { _id: sessionId };
      },
    };
  });

  // Mock active account lookup
  t.mock.method(User, "findOne", (filter) => {
    assert.equal(filter._id, userId);
    assert.equal(filter.accountStatus, "active");

    return {
      select: async (fields) => {
        assert.equal(fields, "+passwordHash");

        if (options.accountAvailable === false) {
          return null;
        }

        return {
          _id: userId,
          passwordHash: originalHash,
        };
      },
    };
  });

  // Mock database transaction
  t.mock.method(
    mongoose.connection,
    "transaction",
    async (operation) => {
      state.transactions++;

      return await operation(dbSession);
    },
  );

  // Mock conditional password update
  t.mock.method(
    User,
    "updateOne",
    async (filter, update, settings) => {
      assert.equal(settings.session, dbSession);
      assert.equal(filter._id, userId);
      assert.equal(filter.passwordHash, originalHash);
      assert.equal(filter.accountStatus, "active");
      assert.equal(update.$inc.__v, 1);

      state.operations.push("updatePassword");

      if (options.modifiedCount === 0) {
        return { modifiedCount: 0 };
      }

      state.savedHash = update.$set.passwordHash;

      return { modifiedCount: 1 };
    },
  );

  // Mock all-session revocation
  t.mock.method(
    AuthSession,
    "updateMany",
    async (filter, update, settings) => {
      assert.equal(settings.session, dbSession);
      assert.equal(filter.userId, userId);
      assert.equal(filter.revokedAt, null);

      assert.equal(
        update.$set.revokeReason,
        "password_change",
      );

      assert.ok(update.$set.revokedAt instanceof Date);

      state.operations.push("revokeSessions");

      const count = options.revokedCount ?? 2;

      return {
        matchedCount: count,
        modifiedCount: count,
      };
    },
  );

  // Mock outstanding reset token invalidation
  t.mock.method(
    PasswordReset,
    "updateMany",
    async (filter, update, settings) => {
      assert.equal(settings.session, dbSession);
      assert.equal(filter.userId, userId);
      assert.equal(filter.consumedAt, null);

      assert.ok(update.$set.consumedAt instanceof Date);

      state.operations.push("invalidateResetTokens");

      if (options.failAt === "resetTokens") {
        throw new Error("Simulated reset token failure");
      }

      return { modifiedCount: 1 };
    },
  );

  // Mock outstanding OTP challenge invalidation
  t.mock.method(
    OtpChallenge,
    "deleteMany",
    async (filter, settings) => {
      assert.equal(settings.session, dbSession);
      assert.equal(filter.userId, userId);

      state.operations.push("invalidateOtpChallenges");

      if (options.failAt === "otpChallenges") {
        throw new Error("Simulated OTP failure");
      }

      return { deletedCount: 1 };
    },
  );

  return state;
};

// Reject inactive authentication session
test("Reject inactive password change session", async (t) => {
  const state = setup(t, {
    activeSession: false,
  });

  const result = await changeUserPassword(validData);

  assert.equal(result.success, false);
  assert.equal(result.code, "SESSION_INVALID");
  assert.equal(state.transactions, 0);
  assert.deepEqual(state.operations, []);
});

// Reject unavailable account
test("Reject unavailable password change account", async (t) => {
  const state = setup(t, {
    accountAvailable: false,
  });

  const result = await changeUserPassword(validData);

  assert.equal(result.success, false);
  assert.equal(result.code, "ACCOUNT_UNAVAILABLE");
  assert.equal(state.transactions, 0);
  assert.deepEqual(state.operations, []);
});

// Reject incorrect current password
test("Reject incorrect current password in service", async (t) => {
  const state = setup(t);

  const result = await changeUserPassword({
    ...validData,
    currentPassword: "IncorrectPassword123!",
  });

  assert.equal(result.success, false);
  assert.equal(result.code, "INVALID_CURRENT_PASSWORD");
  assert.equal(state.transactions, 0);
  assert.deepEqual(state.operations, []);
});

// Reject reuse of current password
test("Reject password reuse in service", async (t) => {
  const state = setup(t);

  const result = await changeUserPassword({
    ...validData,
    newPassword: currentPassword,
  });

  assert.equal(result.success, false);
  assert.equal(result.code, "PASSWORD_REUSED");
  assert.equal(state.transactions, 0);
  assert.deepEqual(state.operations, []);
});

// Recheck authentication inside database transaction
test("Reject session revoked before password update", async (t) => {
  const state = setup(t, {
    transactionSession: false,
  });

  const result = await changeUserPassword(validData);

  assert.equal(result.success, false);
  assert.equal(result.code, "SESSION_INVALID");
  assert.equal(state.sessionChecks, 2);
  assert.equal(state.transactions, 1);
  assert.deepEqual(state.operations, []);
});

// Prevent overwriting concurrently modified password
test("Reject concurrent password modification", async (t) => {
  const state = setup(t, {
    modifiedCount: 0,
  });

  const result = await changeUserPassword(validData);

  assert.equal(result.success, false);
  assert.equal(result.code, "PASSWORD_CHANGE_CONFLICT");

  assert.deepEqual(state.operations, [
    "updatePassword",
  ]);

  assert.equal(state.savedHash, null);
});

// Verify password hashing and credential invalidation
test("Change password and invalidate all credentials", async (t) => {
  const state = setup(t);

  const result = await changeUserPassword(validData);

  assert.deepEqual(result, {
    success: true,
  });

  assert.equal(state.transactions, 1);
  assert.equal(state.sessionChecks, 2);

  assert.deepEqual(state.operations, [
    "updatePassword",
    "revokeSessions",
    "invalidateResetTokens",
    "invalidateOtpChallenges",
  ]);

  // Never store plain text passwords
  assert.notEqual(state.savedHash, newPassword);
  assert.notEqual(state.savedHash, originalHash);

  // Verify newly generated password hash
  assert.equal(
    await comparePassword(newPassword, state.savedHash),
    true,
  );

  assert.equal(
    await comparePassword(currentPassword, state.savedHash),
    false,
  );
});

// Reject password change when sessions cannot be revoked
test("Reject password change when session revocation fails", async (t) => {
  const state = setup(t, {
    revokedCount: 0,
  });

  await assert.rejects(
    () => changeUserPassword(validData),
    /Unable to revoke authentication sessions/,
  );

  assert.deepEqual(state.operations, [
    "updatePassword",
    "revokeSessions",
  ]);
});

// Propagate recovery token invalidation failure
test("Propagate password reset token invalidation failure", async (t) => {
  const state = setup(t, {
    failAt: "resetTokens",
  });

  await assert.rejects(
    () => changeUserPassword(validData),
    /Simulated reset token failure/,
  );

  assert.deepEqual(state.operations, [
    "updatePassword",
    "revokeSessions",
    "invalidateResetTokens",
  ]);
});

// Propagate OTP challenge invalidation failure
test("Propagate OTP challenge invalidation failure", async (t) => {
  const state = setup(t, {
    failAt: "otpChallenges",
  });

  await assert.rejects(
    () => changeUserPassword(validData),
    /Simulated OTP failure/,
  );

  assert.deepEqual(state.operations, [
    "updatePassword",
    "revokeSessions",
    "invalidateResetTokens",
    "invalidateOtpChallenges",
  ]);
});
