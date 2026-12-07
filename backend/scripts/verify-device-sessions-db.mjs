import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { randomUUID } from "node:crypto";

import User from "../src/models/user.model.js";
import AuthSession from "../src/models/authSession.model.js";

import {
  getActiveSessions,
  revokeDeviceSession,
  logoutOtherSessions,
} from "../src/services/deviceSession.service.js";

import { refreshSession } from "../src/services/session.service.js";

import {
  generateRefreshToken,
  hashRefreshToken,
} from "../src/utils/refreshToken.js";

const mongoUri = process.env.WATTHOOD_TEST_MONGO_URI;

// Generate an isolated temporary database name
const databaseName =
  "watthood_test_" + randomUUID().replaceAll("-", "").slice(0, 24);

test("Real device session database integration", async (t) => {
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

    const userIdA = new mongoose.Types.ObjectId();

    const userIdB = new mongoose.Types.ObjectId();

    const now = new Date();

    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    // Seed two independent verified test accounts
    await User.collection.insertMany([
      {
        _id: userIdA,
        name: "Device Test User A",
        email: "device-test-a@example.com",
        role: "driver",
        accountStatus: "active",
        emailVerifiedAt: now,
        __v: 0,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: userIdB,
        name: "Device Test User B",
        email: "device-test-b@example.com",
        role: "driver",
        accountStatus: "active",
        emailVerifiedAt: now,
        __v: 0,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // Create an isolated authentication session
    const seedSession = async (userId, options = {}) => {
      const sessionId = new mongoose.Types.ObjectId();

      const refreshToken = generateRefreshToken(sessionId);

      await AuthSession.collection.insertOne({
        _id: sessionId,
        userId,
        refreshTokenHash: hashRefreshToken(refreshToken),
        usedTokenHashes: [],
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0) Chrome/131.0.0.0 Safari/537.36",
        lastUsedAt: now,
        createdAt: now,
        updatedAt: now,
        expiresAt,
        revokedAt: null,
        revokeReason: null,
        __v: 0,
        ...options,
      });

      return {
        id: sessionId.toString(),
        refreshToken,
      };
    };

    // Seed current and other authentication sessions
    const sessionA = await seedSession(userIdA);

    const sessionB = await seedSession(userIdA);

    const sessionC = await seedSession(userIdA);

    // Seed expired session
    const sessionD = await seedSession(userIdA, {
      expiresAt: new Date(Date.now() - 60 * 1000),
    });

    // Seed previously revoked session
    const sessionE = await seedSession(userIdA, {
      revokedAt: now,
      revokeReason: "logout",
    });

    // Seed session belonging to a different account
    const sessionF = await seedSession(userIdB);

    // Retrieve individual session record
    const readSession = async (sessionId) => {
      return AuthSession.collection.findOne({
        _id: new mongoose.Types.ObjectId(sessionId),
      });
    };

    // Retrieve complete database state
    const readState = async () => ({
      users: await User.collection.find({}).sort({ _id: 1 }).toArray(),

      sessions: await AuthSession.collection
        .find({})
        .sort({ _id: 1 })
        .toArray(),
    });

    // Test 1: List only active sessions belonging to the user
    await t.test("List only owned active sessions", async () => {
      const sessions = await getActiveSessions(userIdA.toString(), sessionA.id);

      const actualIds = sessions.map((session) => session.id).sort();

      const expectedIds = [sessionA.id, sessionB.id, sessionC.id].sort();

      assert.deepEqual(actualIds, expectedIds);

      const currentSessions = sessions.filter((session) => session.isCurrent);

      assert.equal(currentSessions.length, 1);

      assert.equal(currentSessions[0].id, sessionA.id);

      // Verify private authentication credentials are excluded
      for (const session of sessions) {
        assert.equal(Object.hasOwn(session, "refreshTokenHash"), false);

        assert.equal(Object.hasOwn(session, "usedTokenHashes"), false);

        assert.equal(session.device.browser, "Chrome");
      }

      console.log("Session ownership verified");
      console.log("Current session identified");
      console.log("Expired and revoked sessions excluded");
      console.log("Private token hashes excluded");
    });

    // Test 2: Reject unauthorized and invalid revocations
    await t.test("Reject foreign expired and revoked sessions", async () => {
      const before = await readState();

      for (const sessionId of [
        sessionF.id,
        sessionD.id,
        sessionE.id,
        "invalid-session-id",
      ]) {
        const result = await revokeDeviceSession(userIdA.toString(), sessionId);

        assert.equal(result, false);
      }

      const after = await readState();

      assert.deepEqual(after, before);

      console.log("Cross-account revocation blocked");
      console.log("Invalid session revocation blocked");
    });

    // Test 3: Revoke an individual authentication session
    await t.test(
      "Revoke individual session and reject refresh token",
      async () => {
        const result = await revokeDeviceSession(
          userIdA.toString(),
          sessionB.id,
        );

        assert.equal(result, true);

        const revoked = await readSession(sessionB.id);

        assert.ok(revoked.revokedAt instanceof Date);

        assert.equal(revoked.revokeReason, "logout");

        const current = await readSession(sessionA.id);

        assert.equal(current.revokedAt, null);

        // Reject refresh attempts from revoked session
        const refreshed = await refreshSession(sessionB.refreshToken);

        assert.equal(refreshed, null);

        console.log("Individual session revoked");
        console.log("Revoked refresh token rejected");
        console.log("Current session preserved");
      },
    );

    // Test 4: Roll back bulk revocation after database failure
    await t.test(
      "Roll back failed bulk session revocation",
      async (subtest) => {
        const before = await readState();

        const originalUpdateMany = AuthSession.updateMany;

        // Execute real update and then simulate failure
        const mockedUpdate = subtest.mock.method(
          AuthSession,
          "updateMany",
          async function (filter, update, options) {
            await originalUpdateMany.call(this, filter, update, options);

            throw new Error("Simulated bulk revocation failure");
          },
        );

        try {
          await assert.rejects(
            () => logoutOtherSessions(userIdA.toString(), sessionA.id),
            /Simulated bulk revocation failure/,
          );
        } finally {
          mockedUpdate.mock.restore();
        }

        const after = await readState();

        assert.deepEqual(after, before);

        console.log("Bulk revocation rollback verified");
        console.log("User and session records restored");
      },
    );

    // Test 5: Reject invalid current authentication sessions
    await t.test(
      "Reject bulk revocation using inactive or foreign session",
      async () => {
        const before = await readState();

        for (const sessionId of [
          sessionB.id,
          sessionD.id,
          sessionE.id,
          sessionF.id,
        ]) {
          const result = await logoutOtherSessions(
            userIdA.toString(),
            sessionId,
          );

          assert.equal(result, null);
        }

        const after = await readState();

        assert.deepEqual(after, before);

        console.log("Inactive current session rejected");
        console.log("Foreign current session rejected");
        console.log("Unauthorized transaction rolled back");
      },
    );

    // Test 6: Revoke other sessions and preserve current device
    await t.test("Revoke all other active sessions safely", async () => {
      // Seed another active session for bulk revocation
      const sessionG = await seedSession(userIdA);

      const expiredBefore = await readSession(sessionD.id);

      const revokedBefore = await readSession(sessionE.id);

      const foreignBefore = await readSession(sessionF.id);

      const individuallyRevokedBefore = await readSession(sessionB.id);

      const result = await logoutOtherSessions(userIdA.toString(), sessionA.id);

      assert.equal(result, 2);

      // Verify both other active sessions were revoked
      for (const session of [sessionC, sessionG]) {
        const revoked = await readSession(session.id);

        assert.ok(revoked.revokedAt instanceof Date);

        assert.equal(revoked.revokeReason, "logout_all");

        assert.equal(await refreshSession(session.refreshToken), null);
      }

      // Verify current session remains active
      const current = await readSession(sessionA.id);

      assert.equal(current.revokedAt, null);

      // Verify unrelated sessions remain unchanged
      assert.deepEqual(await readSession(sessionD.id), expiredBefore);

      assert.deepEqual(await readSession(sessionE.id), revokedBefore);

      assert.deepEqual(await readSession(sessionF.id), foreignBefore);

      assert.deepEqual(
        await readSession(sessionB.id),
        individuallyRevokedBefore,
      );

      // Verify only current session remains in active list
      const remainingSessions = await getActiveSessions(
        userIdA.toString(),
        sessionA.id,
      );

      assert.equal(remainingSessions.length, 1);

      assert.equal(remainingSessions[0].id, sessionA.id);

      assert.equal(remainingSessions[0].isCurrent, true);

      // Verify repeated bulk logout is harmless
      const repeated = await logoutOtherSessions(
        userIdA.toString(),
        sessionA.id,
      );

      assert.equal(repeated, 0);

      console.log("All other active sessions revoked");
      console.log("Current session preserved");
      console.log("Foreign account protected");
      console.log("Expired sessions unchanged");
      console.log("Previously revoked sessions unchanged");
      console.log("Bulk-revoked refresh tokens rejected");
      console.log("Repeated bulk logout verified");
    });

    // Test 7: Preserve current session when listing limit is reached
    await t.test(
      "Prioritize current session when more than 100 sessions exist",
      async () => {
        // Make current session older than other sessions
        await AuthSession.collection.updateOne(
          {
            _id: new mongoose.Types.ObjectId(sessionA.id),
          },
          {
            $set: {
              lastUsedAt: new Date(Date.now() - 60 * 60 * 1000),
            },
          },
        );

        // Generate 100 additional active sessions
        const additionalSessions = Array.from({ length: 100 }, () => ({
          _id: new mongoose.Types.ObjectId(),
          userId: userIdA,
          refreshTokenHash: randomUUID(),
          usedTokenHashes: [],
          userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/131.0.0.0",
          createdAt: new Date(),
          lastUsedAt: new Date(),
          updatedAt: new Date(),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          revokedAt: null,
          revokeReason: null,
          __v: 0,
        }));

        await AuthSession.collection.insertMany(additionalSessions);

        const sessions = await getActiveSessions(
          userIdA.toString(),
          sessionA.id,
        );

        // Verify maximum response size
        assert.equal(sessions.length, 100);

        // Verify current session is always first
        assert.equal(sessions[0].id, sessionA.id);

        assert.equal(sessions[0].isCurrent, true);

        // Verify exactly one current session
        assert.equal(sessions.filter((session) => session.isCurrent).length, 1);

        console.log("Session listing limit verified");
        console.log("Current session priority verified");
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
