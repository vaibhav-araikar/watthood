import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { randomUUID } from "node:crypto";

import User from "../src/models/user.model.js";
import AuthSession from "../src/models/authSession.model.js";
import PasswordReset from "../src/models/passwordReset.model.js";
import OtpChallenge from "../src/models/otpChallenge.model.js";

import { hashPassword, comparePassword } from "../src/utils/password.js";

import { changeUserPassword } from "../src/services/changePassword.service.js";

import { storePasswordResetToken } from "../src/services/passwordReset.service.js";

import {
  generateResetToken,
  hashResetToken,
} from "../src/utils/passwordReset.js";

const mongoUri = process.env.WATTHOOD_TEST_MONGO_URI;

// Generate an isolated temporary database name
const databaseName =
  "watthood_test_" + randomUUID().replaceAll("-", "").slice(0, 24);

const currentPassword = "ExampleOldPassword123!";
const newPassword = "ExampleNewPassword456!";

test("Real password change transaction integration", async (t) => {
  assert.ok(mongoUri, "WATTHOOD_TEST_MONGO_URI is required");

  try {
    // Connect only to the isolated test database
    await mongoose.connect(mongoUri, {
      dbName: databaseName,
      autoIndex: false,
      autoCreate: false,
      serverSelectionTimeoutMS: 10000,
    });

    assert.equal(mongoose.connection.name, databaseName);

    console.log("Connected to isolated test database");

    const userId = new mongoose.Types.ObjectId();

    const sessionIdA = new mongoose.Types.ObjectId();

    const sessionIdB = new mongoose.Types.ObjectId();

    const originalHash = await hashPassword(currentPassword);

    const now = new Date();

    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    // Seed an isolated verified test user
    await User.collection.insertOne({
      _id: userId,
      name: "Transaction Test User",
      email: "transaction-test@example.com",
      passwordHash: originalHash,
      role: "driver",
      accountStatus: "active",
      emailVerifiedAt: now,
      __v: 0,
      createdAt: now,
      updatedAt: now,
    });

    // Seed two independent authentication sessions
    await AuthSession.collection.insertMany([
      {
        _id: sessionIdA,
        userId,
        refreshTokenHash: "test-session-a",
        revokedAt: null,
        expiresAt,
      },
      {
        _id: sessionIdB,
        userId,
        refreshTokenHash: "test-session-b",
        revokedAt: null,
        expiresAt,
      },
    ]);

    // Seed an outstanding password reset record
    await PasswordReset.collection.insertOne({
      userId,
      email: "transaction-test@example.com",
      tokenHash: "test-reset-token",
      consumedAt: null,
      expiresAt,
      lastRequestedAt: now,
    });

    // Seed an outstanding OTP challenge
    await OtpChallenge.collection.insertOne({
      userId,
      expiresAt,
    });

    const requestData = {
      userId: userId.toString(),
      sessionId: sessionIdA.toString(),
      currentPassword,
      newPassword,
    };

    // Retrieve database state for verification
    const readState = async () => ({
      user: await User.collection.findOne({
        _id: userId,
      }),

      sessions: await AuthSession.collection
        .find({ userId })
        .sort({ _id: 1 })
        .toArray(),

      resetToken: await PasswordReset.collection.findOne({
        userId,
      }),

      otpChallenge: await OtpChallenge.collection.findOne({
        userId,
      }),
    });

    // Test 1: Verify transaction rollback
    await t.test(
      "Rollback all changes after transaction failure",
      async (subtest) => {
        const before = await readState();

        const originalDeleteMany = OtpChallenge.deleteMany;

        // Execute the real deletion and then simulate failure
        const mockedDelete = subtest.mock.method(
          OtpChallenge,
          "deleteMany",
          async function (filter, options) {
            await originalDeleteMany.call(this, filter, options);

            throw new Error("Simulated transaction failure");
          },
        );

        try {
          await assert.rejects(
            () => changeUserPassword(requestData),
            /Simulated transaction failure/,
          );
        } finally {
          mockedDelete.mock.restore();
        }

        const after = await readState();

        // Confirm every database record was restored
        assert.deepEqual(after, before);

        assert.equal(
          await comparePassword(currentPassword, after.user.passwordHash),
          true,
        );

        assert.equal(
          await comparePassword(newPassword, after.user.passwordHash),
          false,
        );

        console.log("Password rollback verified");
        console.log("Session rollback verified");
        console.log("Reset token rollback verified");
        console.log("OTP rollback verified");
      },
    );

    // Test 2: Verify successful password change
    await t.test("Commit successful password change", async () => {
      const result = await changeUserPassword(requestData);

      assert.deepEqual(result, {
        success: true,
      });

      const state = await readState();

      // Verify new password hash
      assert.equal(
        await comparePassword(newPassword, state.user.passwordHash),
        true,
      );

      // Verify old password is rejected
      assert.equal(
        await comparePassword(currentPassword, state.user.passwordHash),
        false,
      );

      assert.notEqual(state.user.passwordHash, newPassword);

      // Verify both authentication sessions are revoked
      assert.equal(state.sessions.length, 2);

      for (const session of state.sessions) {
        assert.ok(session.revokedAt instanceof Date);

        assert.equal(session.revokeReason, "password_change");
      }

      // Verify password reset token is consumed
      assert.ok(state.resetToken.consumedAt instanceof Date);

      // Verify OTP challenge is deleted
      assert.equal(state.otpChallenge, null);

      console.log("New password hash verified");
      console.log("Both sessions revoked");
      console.log("Reset token invalidated");
      console.log("OTP challenge invalidated");
    });

    // Test 3: Reject outdated recovery requests
    await t.test("Reject stale password recovery token issuance", async () => {
      const before = await readState();

      const result = await storePasswordResetToken({
        userId,
        email: "transaction-test@example.com",
        expectedPasswordHash: originalHash,
        tokenHash: hashResetToken(generateResetToken()),
        expiresAt,
        requestedAt: new Date(),
      });

      assert.equal(result, null);

      const after = await readState();

      assert.deepEqual(after, before);

      console.log("Stale password recovery request rejected");
    });

    // Test 4: Allow recovery using updated account credentials
    await t.test(
      "Allow fresh password recovery after password change",
      async () => {
        const state = await readState();

        // Simulate elapsed recovery cooldown in test database
        await PasswordReset.collection.updateOne(
          { userId },
          {
            $set: {
              lastRequestedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
            },
          },
        );

        const tokenHash = hashResetToken(generateResetToken());

        const result = await storePasswordResetToken({
          userId,
          email: "transaction-test@example.com",
          expectedPasswordHash: state.user.passwordHash,
          tokenHash,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
          requestedAt: new Date(),
        });

        assert.ok(result);

        const updated = await readState();

        assert.equal(updated.resetToken.tokenHash, tokenHash);

        assert.equal(updated.resetToken.consumedAt, null);

        assert.equal(updated.user.passwordHash, state.user.passwordHash);

        console.log("Fresh password recovery token issued successfully");
      },
    );
  } finally {
    try {
      // Delete only the temporary database created for this test
      if (
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === databaseName &&
        databaseName.startsWith("watthood_test_")
      ) {
        await mongoose.connection.dropDatabase();

        console.log("Temporary test database removed");
      }
    } finally {
      await mongoose.disconnect();
    }
  }
});
