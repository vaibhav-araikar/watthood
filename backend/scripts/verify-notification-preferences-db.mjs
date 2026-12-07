import test from "node:test";

import assert from "node:assert/strict";

import mongoose from "mongoose";

import { randomUUID } from "node:crypto";

import NotificationPreference from "../src/models/notificationPreference.model.js";

import {
  getNotificationPreferences,
  updateNotificationPreferences,
  resetNotificationPreferences,
} from "../src/services/notificationPreference.service.js";

import {
  createDefaultNotificationPreferences,
} from "../src/utils/notificationPreferences.js";

const mongoUri = process.env.WATTHOOD_TEST_MONGO_URI;

// Generate an isolated temporary database name
const databaseName =
  "watthood_test_" +
  randomUUID().replaceAll("-", "").slice(0, 24);

test("Real notification preference database integration", async (t) => {
  assert.ok(
    mongoUri,
    "WATTHOOD_TEST_MONGO_URI is required",
  );

  try {
    // Connect only to the isolated test database
    await mongoose.connect(mongoUri, {
      dbName: databaseName,

      autoIndex: false,

      autoCreate: false,

      serverSelectionTimeoutMS: 10000,
    });

    assert.equal(
      mongoose.connection.name,
      databaseName,
    );

    console.log("Connected to isolated test database");

    // Explicitly create required database indexes
    await NotificationPreference.createIndexes();

    const indexes =
      await NotificationPreference.collection.indexes();

    const uniqueUserIndex = indexes.find(
      (index) =>
        index.key.userId === 1 &&
        Object.keys(index.key).length === 1 &&
        index.unique === true &&
        !index.sparse &&
        !index.partialFilterExpression,
    );

    assert.ok(
      uniqueUserIndex,
      "Unique notification preference user index is missing",
    );

    console.log("Unique user preference index verified");

    // Generate independent test account identifiers
    const userIdA =
      new mongoose.Types.ObjectId().toString();

    const userIdB =
      new mongoose.Types.ObjectId().toString();

    const userIdC =
      new mongoose.Types.ObjectId().toString();

    // Retrieve raw notification preference document
    const readPreferences = async (userId) => {
      return NotificationPreference.collection.findOne({
        userId: new mongoose.Types.ObjectId(userId),
      });
    };

    // Test 1: Return defaults without creating documents
    await t.test(
      "Return defaults without unnecessary database creation",
      async () => {
        const preferences =
          await getNotificationPreferences(userIdA);

        assert.deepEqual(preferences, {
          ...createDefaultNotificationPreferences(),

          updatedAt: null,
        });

        const count =
          await NotificationPreference.countDocuments();

        assert.equal(count, 0);

        console.log("Default preferences returned");

        console.log("No unnecessary document created");
      },
    );

    // Test 2: Save preferences for the first time
    await t.test(
      "Persist first-time notification preferences",
      async () => {
        const preferences =
          await updateNotificationPreferences(
            userIdA,
            {
              channels: {
                email: false,
              },

              categories: {
                productUpdates: true,
              },
            },
          );

        assert.equal(
          preferences.channels.email,
          false,
        );

        assert.equal(
          preferences.categories.productUpdates,
          true,
        );

        assert.equal(
          preferences.channels.inApp,
          true,
        );

        assert.equal(
          preferences.channels.push,
          false,
        );

        assert.ok(
          preferences.updatedAt instanceof Date,
        );

        const saved =
          await readPreferences(userIdA);

        assert.ok(saved);

        assert.equal(
          saved.userId.toString(),
          userIdA,
        );

        assert.equal(
          saved.channels.email,
          false,
        );

        assert.equal(
          saved.categories.productUpdates,
          true,
        );

        // Verify every default field was persisted
        assert.deepEqual(saved.channels, {
          inApp: true,
          email: false,
          push: false,
        });

        assert.deepEqual(saved.categories, {
          ...createDefaultNotificationPreferences()
            .categories,

          productUpdates: true,
        });

        assert.ok(
          saved.createdAt instanceof Date,
        );

        assert.ok(
          saved.updatedAt instanceof Date,
        );

        console.log("First preference document created");

        console.log("Default fields persisted correctly");
      },
    );

    // Test 3: Preserve unrelated preference fields
    await t.test(
      "Preserve existing fields during partial updates",
      async () => {
        const before =
          await readPreferences(userIdA);

        const preferences =
          await updateNotificationPreferences(
            userIdA,
            {
              channels: {
                push: true,
              },
            },
          );

        assert.equal(
          preferences.channels.push,
          true,
        );

        assert.equal(
          preferences.channels.email,
          false,
        );

        assert.equal(
          preferences.categories.productUpdates,
          true,
        );

        const after =
          await readPreferences(userIdA);

        assert.deepEqual(
          after._id,
          before._id,
        );

        assert.deepEqual(
          after.createdAt,
          before.createdAt,
        );

        assert.deepEqual(after.channels, {
          ...before.channels,

          push: true,
        });

        assert.deepEqual(
          after.categories,
          before.categories,
        );

        const fetched =
          await getNotificationPreferences(userIdA);

        assert.deepEqual(
          fetched,
          preferences,
        );

        console.log("Atomic partial update verified");

        console.log("Unrelated preferences preserved");

        console.log("Saved preferences retrieved successfully");
      },
    );

    // Test 4: Keep separate account preferences isolated
    await t.test(
      "Isolate notification preferences between accounts",
      async () => {
        const accountABefore =
          await readPreferences(userIdA);

        const accountBDefaults =
          await getNotificationPreferences(userIdB);

        assert.deepEqual(accountBDefaults, {
          ...createDefaultNotificationPreferences(),

          updatedAt: null,
        });

        await updateNotificationPreferences(
          userIdB,
          {
            channels: {
              inApp: false,
            },

            categories: {
              offersAndPromotions: true,
            },
          },
        );

        const accountBAfter =
          await getNotificationPreferences(userIdB);

        assert.equal(
          accountBAfter.channels.inApp,
          false,
        );

        assert.equal(
          accountBAfter.categories.offersAndPromotions,
          true,
        );

        assert.deepEqual(
          await readPreferences(userIdA),
          accountABefore,
        );

        console.log("Separate account preferences verified");

        console.log("Account A remained unchanged");
      },
    );

    // Test 5: Handle concurrent first-time preference saves
    await t.test(
      "Prevent duplicate documents during concurrent preference creation",
      async () => {
        const updates = [
          {
            channels: {
              email: false,
            },
          },

          {
            channels: {
              push: true,
            },
          },

          {
            categories: {
              bookingUpdates: false,
            },
          },

          {
            categories: {
              productUpdates: true,
            },
          },

          {
            categories: {
              offersAndPromotions: true,
            },
          },
        ];

        // Execute independent updates simultaneously
        await Promise.all(
          updates.map((preferences) =>
            updateNotificationPreferences(
              userIdC,
              preferences,
            ),
          ),
        );

        const documents =
          await NotificationPreference.countDocuments({
            userId: userIdC,
          });

        assert.equal(documents, 1);

        const saved =
          await getNotificationPreferences(userIdC);

        assert.deepEqual(saved.channels, {
          inApp: true,

          email: false,

          push: true,
        });

        assert.deepEqual(saved.categories, {
          ...createDefaultNotificationPreferences()
            .categories,

          bookingUpdates: false,

          productUpdates: true,

          offersAndPromotions: true,
        });

        console.log("Five concurrent updates completed");

        console.log("Only one preference document exists");

        console.log("No independent preference updates lost");
      },
    );

    // Test 6: Verify actual MongoDB unique index enforcement
    await t.test(
      "Reject duplicate preference documents at database level",
      async () => {
        const before =
          await readPreferences(userIdA);

        await assert.rejects(
          NotificationPreference.collection.insertOne({
            userId:
              new mongoose.Types.ObjectId(userIdA),

            ...createDefaultNotificationPreferences(),

            createdAt: new Date(),

            updatedAt: new Date(),
          }),

          (error) => error.code === 11000,
        );

        const documents =
          await NotificationPreference.countDocuments({
            userId: userIdA,
          });

        assert.equal(documents, 1);

        assert.deepEqual(
          await readPreferences(userIdA),
          before,
        );

        console.log("Duplicate document rejected by MongoDB");

        console.log("Original preference document preserved");
      },
    );

    // Test 7: Reject invalid preference updates without mutation
    await t.test(
      "Reject invalid and unauthorized preference updates",
      async () => {
        const before =
          await readPreferences(userIdA);

        const accountBBefore =
          await readPreferences(userIdB);

        const invalidUpdates = [
          {
            channels: {
              email: "false",
            },
          },

          {
            channels: {
              push: 1,
            },
          },

          {
            categories: {
              securityAlerts: false,
            },
          },

          {
            userId: userIdB,

            channels: {
              email: true,
            },
          },

          {
            channels: {
              email: true,

              push: "true",
            },
          },
        ];

        for (const preferences of invalidUpdates) {
          await assert.rejects(
            updateNotificationPreferences(
              userIdA,
              preferences,
            ),

            /Invalid notification preferences/,
          );
        }

        assert.deepEqual(
          await readPreferences(userIdA),
          before,
        );

        assert.deepEqual(
          await readPreferences(userIdB),
          accountBBefore,
        );

        console.log("Invalid boolean values rejected");

        console.log("Unauthorized fields rejected");

        console.log("Invalid updates did not modify database");
      },
    );

    // Test 8: Reset preferences without affecting other accounts
    await t.test(
      "Restore default notification preferences safely",
      async () => {
        const accountABefore =
          await readPreferences(userIdA);

        const accountBBefore =
          await readPreferences(userIdB);

        const accountCBefore =
          await readPreferences(userIdC);

        const defaults =
          createDefaultNotificationPreferences();

        const preferences =
          await resetNotificationPreferences(userIdA);

        assert.deepEqual(
          preferences.channels,
          defaults.channels,
        );

        assert.deepEqual(
          preferences.categories,
          defaults.categories,
        );

        const accountAAfter =
          await readPreferences(userIdA);

        assert.deepEqual(
          accountAAfter._id,
          accountABefore._id,
        );

        assert.deepEqual(
          accountAAfter.createdAt,
          accountABefore.createdAt,
        );

        assert.deepEqual(
          accountAAfter.channels,
          defaults.channels,
        );

        assert.deepEqual(
          accountAAfter.categories,
          defaults.categories,
        );

        assert.deepEqual(
          await readPreferences(userIdB),
          accountBBefore,
        );

        assert.deepEqual(
          await readPreferences(userIdC),
          accountCBefore,
        );

        // Verify repeated resets remain safe
        const repeated =
          await resetNotificationPreferences(userIdA);

        assert.deepEqual(
          repeated.channels,
          defaults.channels,
        );

        assert.deepEqual(
          repeated.categories,
          defaults.categories,
        );

        const totalDocuments =
          await NotificationPreference.countDocuments();

        assert.equal(totalDocuments, 3);

        console.log("Default preferences restored");

        console.log("Other accounts remained unchanged");

        console.log("Repeated reset verified");

        console.log("One preference document per account verified");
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
