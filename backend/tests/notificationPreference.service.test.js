import test from "node:test";

import assert from "node:assert/strict";

import mongoose from "mongoose";

import NotificationPreference from "../src/models/notificationPreference.model.js";

import {
  getNotificationPreferences,
  updateNotificationPreferences,
  resetNotificationPreferences,
} from "../src/services/notificationPreference.service.js";

import {
  createDefaultNotificationPreferences,
} from "../src/utils/notificationPreferences.js";

const userId =
  new mongoose.Types.ObjectId().toString();

// Generate a mock database query
const createMockQuery = (result) => ({
  lean: async () => result,
});

// Verify default preferences without database creation
test("Return default preferences for existing users", async (t) => {
  const findMock = t.mock.method(
    NotificationPreference,
    "findOne",
    (filter) => {
      assert.deepEqual(filter, { userId });

      return createMockQuery(null);
    },
  );

  const updateMock = t.mock.method(
    NotificationPreference,
    "findOneAndUpdate",
    () => {
      throw new Error("Unexpected database write");
    },
  );

  const preferences =
    await getNotificationPreferences(userId);

  assert.deepEqual(preferences, {
    ...createDefaultNotificationPreferences(),

    updatedAt: null,
  });

  assert.equal(findMock.mock.callCount(), 1);

  assert.equal(updateMock.mock.callCount(), 0);
});

// Verify saved notification preferences
test("Return saved notification preferences", async (t) => {
  const updatedAt = new Date();

  t.mock.method(
    NotificationPreference,
    "findOne",
    () =>
      createMockQuery({
        ...createDefaultNotificationPreferences(),

        channels: {
          inApp: true,
          email: false,
          push: true,
        },

        updatedAt,

        userId,

        __v: 0,
      }),
  );

  const preferences =
    await getNotificationPreferences(userId);

  assert.equal(
    preferences.channels.email,
    false,
  );

  assert.equal(
    preferences.channels.push,
    true,
  );

  assert.equal(
    preferences.updatedAt,
    updatedAt,
  );

  assert.equal(
    Object.hasOwn(preferences, "userId"),
    false,
  );

  assert.equal(
    Object.hasOwn(preferences, "__v"),
    false,
  );
});

// Verify missing saved fields use defaults
test("Return defaults for missing preference fields", async (t) => {
  t.mock.method(
    NotificationPreference,
    "findOne",
    () =>
      createMockQuery({
        channels: {
          email: false,
        },
      }),
  );

  const preferences =
    await getNotificationPreferences(userId);

  assert.equal(
    preferences.channels.email,
    false,
  );

  assert.equal(
    preferences.channels.inApp,
    true,
  );

  assert.equal(
    preferences.channels.push,
    false,
  );

  assert.equal(
    preferences.categories.bookingUpdates,
    true,
  );
});

// Verify partial updates preserve unrelated fields
test("Build atomic partial notification preference updates", async (t) => {
  const savedPreferences =
    createDefaultNotificationPreferences();

  savedPreferences.channels.email = false;

  savedPreferences.channels.push = true;

  const updateMock = t.mock.method(
    NotificationPreference,
    "findOneAndUpdate",
    (filter, update, options) => {
      assert.deepEqual(filter, { userId });

      assert.deepEqual(update.$set, {
        "channels.email": false,
      });

      assert.equal(
        update.$setOnInsert["channels.push"],
        false,
      );

      assert.equal(
        Object.hasOwn(
          update.$setOnInsert,
          "channels.email",
        ),
        false,
      );

      assert.equal(options.upsert, true);

      assert.equal(
        options.returnDocument,
        "after",
      );

      assert.equal(
        options.runValidators,
        true,
      );

      assert.equal(
        options.setDefaultsOnInsert,
        false,
      );

      return createMockQuery(
        savedPreferences,
      );
    },
  );

  const preferences =
    await updateNotificationPreferences(
      userId,
      {
        channels: {
          email: false,
        },
      },
    );

  assert.equal(
    preferences.channels.email,
    false,
  );

  assert.equal(
    preferences.channels.push,
    true,
  );

  assert.equal(
    updateMock.mock.callCount(),
    1,
  );
});

// Verify duplicate-key retry for concurrent creation
test("Retry concurrent notification preference creation", async (t) => {
  const savedPreferences =
    createDefaultNotificationPreferences();

  savedPreferences.channels.email = false;

  const duplicateError = Object.assign(
    new Error("Duplicate user preference"),
    {
      code: 11000,

      keyPattern: {
        userId: 1,
      },
    },
  );

  let attempts = 0;

  t.mock.method(
    NotificationPreference,
    "findOneAndUpdate",
    (filter, update, options) => {
      attempts += 1;

      assert.deepEqual(filter, { userId });

      if (attempts === 1) {
        assert.equal(options.upsert, true);

        return {
          lean: async () => {
            throw duplicateError;
          },
        };
      }

      assert.equal(options.upsert, false);

      assert.deepEqual(update, {
        $set: {
          "channels.email": false,
        },
      });

      return createMockQuery(
        savedPreferences,
      );
    },
  );

  const preferences =
    await updateNotificationPreferences(
      userId,
      {
        channels: {
          email: false,
        },
      },
    );

  assert.equal(attempts, 2);

  assert.equal(
    preferences.channels.email,
    false,
  );
});

// Verify unrelated database errors are propagated
test("Propagate notification preference database errors", async (t) => {
  t.mock.method(
    NotificationPreference,
    "findOneAndUpdate",
    () => ({
      lean: async () => {
        throw new Error(
          "Database unavailable",
        );
      },
    }),
  );

  await assert.rejects(
    updateNotificationPreferences(
      userId,
      {
        channels: {
          email: false,
        },
      },
    ),

    /Database unavailable/,
  );
});

// Verify reset restores every supported preference
test("Restore all default notification preferences", async (t) => {
  const defaults =
    createDefaultNotificationPreferences();

  t.mock.method(
    NotificationPreference,
    "findOneAndUpdate",
    (filter, update) => {
      assert.deepEqual(filter, { userId });

      assert.deepEqual(update.$set, {
        "channels.inApp": true,
        "channels.email": true,
        "channels.push": false,
        "categories.bookingUpdates": true,
        "categories.chargingUpdates": true,
        "categories.nearbyChargingOpportunities": true,
        "categories.paymentUpdates": true,
        "categories.offersAndPromotions": false,
        "categories.productUpdates": false,
      });

      return createMockQuery(defaults);
    },
  );

  const preferences =
    await resetNotificationPreferences(userId);

  assert.deepEqual(preferences, {
    ...defaults,

    updatedAt: null,
  });
});

// Reject invalid account identifiers
test("Reject invalid notification preference owners", async () => {
  for (const invalidId of [
    undefined,
    null,
    "",
    "invalid-user-id",
  ]) {
    await assert.rejects(
      getNotificationPreferences(invalidId),

      /Invalid notification preference user ID/,
    );

    await assert.rejects(
      updateNotificationPreferences(
        invalidId,
        {
          channels: {
            email: false,
          },
        },
      ),

      /Invalid notification preference user ID/,
    );
  }
});

// Reject invalid direct service updates
test("Reject unauthorized notification preference updates in service", async (t) => {
  const updateMock = t.mock.method(
    NotificationPreference,
    "findOneAndUpdate",
    () => {
      throw new Error("Unexpected database write");
    },
  );

  await assert.rejects(
    updateNotificationPreferences(
      userId,
      {
        userId:
          new mongoose.Types.ObjectId().toString(),

        channels: {
          email: false,
        },
      },
    ),

    /Invalid notification preferences/,
  );

  assert.equal(
    updateMock.mock.callCount(),
    0,
  );
});

// Reject an unsuccessful preference save
test("Reject missing notification preference update result", async (t) => {
  t.mock.method(
    NotificationPreference,
    "findOneAndUpdate",
    () => createMockQuery(null),
  );

  await assert.rejects(
    updateNotificationPreferences(
      userId,
      {
        channels: {
          email: false,
        },
      },
    ),

    /Unable to save notification preferences/,
  );
});
