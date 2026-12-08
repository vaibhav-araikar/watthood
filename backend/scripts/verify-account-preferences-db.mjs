import test from "node:test";

import assert from "node:assert/strict";

import mongoose from "mongoose";

import { randomUUID } from "node:crypto";

import AccountPreference from "../src/models/accountPreference.model.js";

import NotificationPreference from "../src/models/notificationPreference.model.js";

import {
  getAccountPreferences,
  updateAccountPreferences,
  resetAccountPreferences,
} from "../src/services/accountPreference.service.js";

import { createDefaultAccountPreferences } from "../src/utils/accountPreferences.js";

// Generate isolated database and account identifiers
const databaseName = `watthood_test_${randomUUID().replaceAll("-", "").slice(0, 20).slice(0, 20)}`;

const createUserId = () => new mongoose.Types.ObjectId().toString();

// Run real MongoDB account preference integration tests
test(
  "Account Preferences MongoDB integration",
  {
    timeout: 120_000,
  },

  async (t) => {
    const mongoUri = process.env.WATTHOOD_TEST_MONGO_URI;

    if (!mongoUri) {
      throw new Error("WATTHOOD_TEST_MONGO_URI is required");
    }

    // Prevent accidental testing against application databases
    assert.match(databaseName, /^watthood_test_[a-f0-9]{20}$/);

    try {
      // Connect only to the isolated temporary database
      await mongoose.connect(mongoUri, {
        dbName: databaseName,

        autoIndex: false,

        autoCreate: false,

        serverSelectionTimeoutMS: 15_000,
      });

      assert.equal(mongoose.connection.name, databaseName);

      console.log(`Connected to isolated database: ${databaseName}`);

      // Create required indexes before running integration tests
      await AccountPreference.createIndexes();

      await NotificationPreference.createIndexes();

      // Verify defaults without database writes
      await t.test(
        "Return defaults without creating an account preference document",

        async () => {
          const userId = createUserId();

          const preferences = await getAccountPreferences(userId);

          assert.deepEqual(preferences, {
            ...createDefaultAccountPreferences(),

            updatedAt: null,
          });

          const documentCount = await AccountPreference.countDocuments({
            userId,
          });

          assert.equal(documentCount, 0);
        },
      );

      // Verify first-time partial preference persistence
      await t.test(
        "Persist first-time partial account preferences",

        async () => {
          const userId = createUserId();

          const preferences = await updateAccountPreferences(userId, {
            charging: {
              distanceUnit: "mi",
            },
          });

          assert.equal(preferences.charging.distanceUnit, "mi");

          assert.equal(preferences.charging.searchRadiusKm, 10);

          assert.equal(preferences.appearance.reducedMotion, "system");

          assert.equal(preferences.regional.timeZone, "Asia/Kolkata");

          assert.ok(preferences.updatedAt instanceof Date);

          const stored = await AccountPreference.findOne({
            userId,
          }).lean();

          assert.ok(stored);

          assert.equal(stored.charging.distanceUnit, "mi");

          assert.equal(stored.charging.searchRadiusKm, 10);
        },
      );

      // Verify unrelated fields remain unchanged
      await t.test(
        "Preserve unrelated account preferences during partial updates",

        async () => {
          const userId = createUserId();

          await updateAccountPreferences(userId, {
            appearance: {
              reducedMotion: "reduce",
            },

            regional: {
              timeZone: "UTC",
            },

            charging: {
              distanceUnit: "mi",

              searchRadiusKm: 30,
            },
          });

          await updateAccountPreferences(userId, {
            charging: {
              searchRadiusKm: 50,
            },
          });

          const preferences = await getAccountPreferences(userId);

          assert.deepEqual(preferences.appearance, {
            reducedMotion: "reduce",
          });

          assert.deepEqual(preferences.regional, {
            timeZone: "UTC",
          });

          assert.deepEqual(preferences.charging, {
            distanceUnit: "mi",

            searchRadiusKm: 50,
          });

          assert.equal(
            await AccountPreference.countDocuments({
              userId,
            }),

            1,
          );
        },
      );

      // Verify concurrent first-time document creation
      await t.test(
        "Handle concurrent first-time account preference creation",

        async () => {
          const userId = createUserId();

          await Promise.all([
            updateAccountPreferences(userId, {
              appearance: {
                reducedMotion: "reduce",
              },
            }),

            updateAccountPreferences(userId, {
              regional: {
                timeZone: "UTC",
              },
            }),

            updateAccountPreferences(userId, {
              charging: {
                distanceUnit: "mi",
              },
            }),

            updateAccountPreferences(userId, {
              charging: {
                searchRadiusKm: 50,
              },
            }),
          ]);

          const preferences = await getAccountPreferences(userId);

          assert.deepEqual(preferences.appearance, {
            reducedMotion: "reduce",
          });

          assert.deepEqual(preferences.regional, {
            timeZone: "UTC",
          });

          assert.deepEqual(preferences.charging, {
            distanceUnit: "mi",

            searchRadiusKm: 50,
          });

          const documentCount = await AccountPreference.countDocuments({
            userId,
          });

          assert.equal(documentCount, 1);
        },
      );

      // Verify concurrent updates to an existing document
      await t.test(
        "Preserve concurrent independent account preference updates",

        async () => {
          const userId = createUserId();

          await updateAccountPreferences(userId, {
            charging: {
              searchRadiusKm: 30,
            },
          });

          await Promise.all([
            updateAccountPreferences(userId, {
              charging: {
                distanceUnit: "mi",
              },
            }),

            updateAccountPreferences(userId, {
              regional: {
                timeZone: "UTC",
              },
            }),

            updateAccountPreferences(userId, {
              appearance: {
                reducedMotion: "reduce",
              },
            }),
          ]);

          const preferences = await getAccountPreferences(userId);

          assert.equal(preferences.charging.searchRadiusKm, 30);

          assert.equal(preferences.charging.distanceUnit, "mi");

          assert.equal(preferences.regional.timeZone, "UTC");

          assert.equal(preferences.appearance.reducedMotion, "reduce");
        },
      );

      // Verify MongoDB enforces unique account preference ownership
      await t.test(
        "Enforce unique account preference user index",

        async () => {
          const userId = createUserId();

          const indexes = await AccountPreference.collection.indexes();

          const uniqueUserIndex = indexes.some(
            (index) => index.key.userId === 1 && index.unique === true,
          );

          assert.equal(uniqueUserIndex, true);

          await AccountPreference.create({
            userId,
          });

          await assert.rejects(
            AccountPreference.create({
              userId,
            }),

            (error) => error.code === 11000,
          );

          assert.equal(
            await AccountPreference.countDocuments({
              userId,
            }),

            1,
          );
        },
      );

      // Verify account preferences remain isolated
      await t.test(
        "Isolate account preferences between users",

        async () => {
          const userA = createUserId();

          const userB = createUserId();

          await updateAccountPreferences(userA, {
            charging: {
              searchRadiusKm: 50,
            },
          });

          await updateAccountPreferences(userB, {
            charging: {
              searchRadiusKm: 5,
            },
          });

          await updateAccountPreferences(userA, {
            regional: {
              timeZone: "UTC",
            },
          });

          const preferencesA = await getAccountPreferences(userA);

          const preferencesB = await getAccountPreferences(userB);

          assert.equal(preferencesA.charging.searchRadiusKm, 50);

          assert.equal(preferencesB.charging.searchRadiusKm, 5);

          assert.equal(preferencesA.regional.timeZone, "UTC");

          assert.equal(preferencesB.regional.timeZone, "Asia/Kolkata");

          await resetAccountPreferences(userA);

          const updatedPreferencesB = await getAccountPreferences(userB);

          assert.deepEqual(updatedPreferencesB, preferencesB);
        },
      );

      // Verify reset and notification preference isolation
      await t.test(
        "Restore account defaults without modifying notification preferences",

        async () => {
          const userId = createUserId();

          await NotificationPreference.create({
            userId,

            channels: {
              email: false,
            },
          });

          const notificationsBefore = await NotificationPreference.findOne({
            userId,
          }).lean();

          await updateAccountPreferences(userId, {
            appearance: {
              reducedMotion: "reduce",
            },

            regional: {
              timeZone: "UTC",
            },

            charging: {
              distanceUnit: "mi",

              searchRadiusKm: 50,
            },
          });

          const restored = await resetAccountPreferences(userId);

          const defaults = createDefaultAccountPreferences();

          assert.deepEqual(restored.appearance, defaults.appearance);

          assert.deepEqual(restored.regional, defaults.regional);

          assert.deepEqual(restored.charging, defaults.charging);

          // Verify defaults persist after another read
          const persisted = await getAccountPreferences(userId);

          assert.deepEqual(persisted, restored);

          // Verify repeated reset preserves default values
          const repeatedReset = await resetAccountPreferences(userId);

          assert.deepEqual(repeatedReset.charging, defaults.charging);

          const notificationsAfter = await NotificationPreference.findOne({
            userId,
          }).lean();

          assert.deepEqual(notificationsAfter, notificationsBefore);

          assert.equal(
            await AccountPreference.countDocuments({
              userId,
            }),

            1,
          );
        },
      );

      // Verify invalid updates cannot modify database data
      await t.test(
        "Reject invalid account preferences without database writes",

        async () => {
          const userId = createUserId();

          await assert.rejects(
            updateAccountPreferences(userId, {
              charging: {
                searchRadiusKm: "20",
              },
            }),

            /Invalid account preferences/,
          );

          assert.equal(
            await AccountPreference.countDocuments({
              userId,
            }),

            0,
          );

          const original = await updateAccountPreferences(userId, {
            charging: {
              searchRadiusKm: 30,
            },
          });

          // Reject mixed valid and invalid fields
          await assert.rejects(
            updateAccountPreferences(userId, {
              regional: {
                timeZone: "UTC",
              },

              charging: {
                searchRadiusKm: 999,
              },
            }),

            /Invalid account preferences/,
          );

          const current = await getAccountPreferences(userId);

          assert.deepEqual(current, original);
        },
      );
    } finally {
      try {
        // Delete only the isolated database created by this script
        if (
          mongoose.connection.readyState === 1 &&
          mongoose.connection.name === databaseName &&
          /^watthood_test_[a-f0-9]{20}$/.test(databaseName)
        ) {
          await mongoose.connection.dropDatabase();

          console.log(`Temporary database removed: ${databaseName}`);
        }
      } finally {
        // Always close the database connection
        await mongoose.disconnect();
      }
    }
  },
);

