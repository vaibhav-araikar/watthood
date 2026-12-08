import test from "node:test";

import assert from "node:assert/strict";

import mongoose from "mongoose";

import AccountPreference from "../src/models/accountPreference.model.js";

import {
  getAccountPreferences,
  updateAccountPreferences,
  resetAccountPreferences,
} from "../src/services/accountPreference.service.js";

import {
  createDefaultAccountPreferences,
} from "../src/utils/accountPreferences.js";

const userId =
  new mongoose.Types.ObjectId().toString();

// Generate a mock database query
const createMockQuery = (result) => ({
  lean: async () => result,
});

// Verify default preferences without database creation
test("Return default account preferences without database creation", async (t) => {
  const findMock = t.mock.method(
    AccountPreference,
    "findOne",
    (filter) => {
      assert.deepEqual(filter, { userId });

      return createMockQuery(null);
    },
  );

  const updateMock = t.mock.method(
    AccountPreference,
    "findOneAndUpdate",
    () => {
      throw new Error("Unexpected database write");
    },
  );

  const preferences =
    await getAccountPreferences(userId);

  assert.deepEqual(preferences, {
    ...createDefaultAccountPreferences(),

    updatedAt: null,
  });

  assert.equal(
    findMock.mock.callCount(),
    1,
  );

  assert.equal(
    updateMock.mock.callCount(),
    0,
  );
});

// Verify saved account preferences
test("Return saved account preferences", async (t) => {
  const updatedAt = new Date();

  t.mock.method(
    AccountPreference,
    "findOne",
    () =>
      createMockQuery({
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

        updatedAt,

        userId,

        __v: 0,
      }),
  );

  const preferences =
    await getAccountPreferences(userId);

  assert.deepEqual(preferences, {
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

    updatedAt,
  });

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
test("Return defaults for missing account preference fields", async (t) => {
  t.mock.method(
    AccountPreference,
    "findOne",
    () =>
      createMockQuery({
        charging: {
          distanceUnit: "mi",
        },
      }),
  );

  const preferences =
    await getAccountPreferences(userId);

  assert.equal(
    preferences.charging.distanceUnit,
    "mi",
  );

  assert.equal(
    preferences.charging.searchRadiusKm,
    10,
  );

  assert.equal(
    preferences.appearance.reducedMotion,
    "system",
  );

  assert.equal(
    preferences.regional.timeZone,
    "Asia/Kolkata",
  );
});

// Verify unsupported stored values fall back to defaults
test("Return defaults for unsupported stored account preferences", async (t) => {
  t.mock.method(
    AccountPreference,
    "findOne",
    () =>
      createMockQuery({
        appearance: {
          reducedMotion: "invalid",
        },

        regional: {
          timeZone: "invalid-zone",
        },

        charging: {
          distanceUnit: "meters",

          searchRadiusKm: "20",
        },
      }),
  );

  const preferences =
    await getAccountPreferences(userId);

  assert.deepEqual(preferences, {
    ...createDefaultAccountPreferences(),

    updatedAt: null,
  });
});

// Verify partial updates preserve unrelated fields
test("Build atomic partial account preference updates", async (t) => {
  const savedPreferences =
    createDefaultAccountPreferences();

  savedPreferences.charging.distanceUnit = "mi";

  savedPreferences.charging.searchRadiusKm = 30;

  savedPreferences.regional.timeZone = "UTC";

  const updateMock = t.mock.method(
    AccountPreference,
    "findOneAndUpdate",
    (filter, update, options) => {
      assert.deepEqual(filter, { userId });

      assert.deepEqual(update.$set, {
        "charging.distanceUnit": "mi",
      });

      assert.deepEqual(update.$setOnInsert, {
        "appearance.reducedMotion": "system",

        "regional.timeZone": "Asia/Kolkata",

        "charging.searchRadiusKm": 10,
      });

      assert.equal(
        Object.hasOwn(
          update.$setOnInsert,
          "charging.distanceUnit",
        ),
        false,
      );

      assert.equal(
        options.upsert,
        true,
      );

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
    await updateAccountPreferences(
      userId,
      {
        charging: {
          distanceUnit: "mi",
        },
      },
    );

  assert.equal(
    preferences.charging.distanceUnit,
    "mi",
  );

  assert.equal(
    preferences.charging.searchRadiusKm,
    30,
  );

  assert.equal(
    preferences.regional.timeZone,
    "UTC",
  );

  assert.equal(
    updateMock.mock.callCount(),
    1,
  );
});

// Verify duplicate-key retry for concurrent creation
test("Retry concurrent account preference creation", async (t) => {
  const savedPreferences =
    createDefaultAccountPreferences();

  savedPreferences.charging.searchRadiusKm = 20;

  const duplicateError = Object.assign(
    new Error("Duplicate account preference"),
    {
      code: 11000,

      keyPattern: {
        userId: 1,
      },
    },
  );

  let attempts = 0;

  t.mock.method(
    AccountPreference,
    "findOneAndUpdate",
    (filter, update, options) => {
      attempts += 1;

      assert.deepEqual(filter, { userId });

      if (attempts === 1) {
        assert.equal(
          options.upsert,
          true,
        );

        return {
          lean: async () => {
            throw duplicateError;
          },
        };
      }

      assert.equal(
        options.upsert,
        false,
      );

      assert.deepEqual(update, {
        $set: {
          "charging.searchRadiusKm": 20,
        },
      });

      return createMockQuery(
        savedPreferences,
      );
    },
  );

  const preferences =
    await updateAccountPreferences(
      userId,
      {
        charging: {
          searchRadiusKm: 20,
        },
      },
    );

  assert.equal(attempts, 2);

  assert.equal(
    preferences.charging.searchRadiusKm,
    20,
  );
});

// Verify unrelated database errors are propagated
test("Propagate account preference database errors", async (t) => {
  t.mock.method(
    AccountPreference,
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
    updateAccountPreferences(
      userId,
      {
        regional: {
          timeZone: "UTC",
        },
      },
    ),

    /Database unavailable/,
  );
});

// Verify reset restores every supported preference
test("Restore all default account preferences", async (t) => {
  const defaults =
    createDefaultAccountPreferences();

  t.mock.method(
    AccountPreference,
    "findOneAndUpdate",
    (filter, update) => {
      assert.deepEqual(filter, { userId });

      assert.deepEqual(update.$set, {
        "appearance.reducedMotion": "system",

        "regional.timeZone": "Asia/Kolkata",

        "charging.distanceUnit": "km",

        "charging.searchRadiusKm": 10,
      });

      assert.equal(
        update.$setOnInsert,
        undefined,
      );

      return createMockQuery(defaults);
    },
  );

  const preferences =
    await resetAccountPreferences(userId);

  assert.deepEqual(preferences, {
    ...defaults,

    updatedAt: null,
  });
});

// Reject invalid account identifiers
test("Reject invalid account preference owners in service", async (t) => {
  const findMock = t.mock.method(
    AccountPreference,
    "findOne",
    () => {
      throw new Error("Unexpected database read");
    },
  );

  const updateMock = t.mock.method(
    AccountPreference,
    "findOneAndUpdate",
    () => {
      throw new Error("Unexpected database write");
    },
  );

  for (const invalidId of [
    undefined,
    null,
    "",
    "invalid-user-id",
  ]) {
    await assert.rejects(
      getAccountPreferences(invalidId),

      /Invalid account preference user ID/,
    );

    await assert.rejects(
      updateAccountPreferences(
        invalidId,
        {
          charging: {
            searchRadiusKm: 20,
          },
        },
      ),

      /Invalid account preference user ID/,
    );

    await assert.rejects(
      resetAccountPreferences(invalidId),

      /Invalid account preference user ID/,
    );
  }

  assert.equal(
    findMock.mock.callCount(),
    0,
  );

  assert.equal(
    updateMock.mock.callCount(),
    0,
  );
});

// Reject invalid and unauthorized direct service updates
test("Reject unauthorized account preference updates in service", async (t) => {
  const updateMock = t.mock.method(
    AccountPreference,
    "findOneAndUpdate",
    () => {
      throw new Error("Unexpected database write");
    },
  );

  const invalidUpdates = [
    {
      userId:
        new mongoose.Types.ObjectId().toString(),

      charging: {
        searchRadiusKm: 20,
      },
    },

    {
      charging: {
        searchRadiusKm: "20",
      },
    },

    {
      appearance: {
        theme: "light",
      },
    },

    {
      regional: {
        currency: "USD",
      },
    },

    {
      appearance: {
        reducedMotion: "reduce",
      },

      charging: {
        distanceUnit: "invalid",
      },
    },
  ];

  for (const preferences of invalidUpdates) {
    await assert.rejects(
      updateAccountPreferences(
        userId,
        preferences,
      ),

      /Invalid account preferences/,
    );
  }

  assert.equal(
    updateMock.mock.callCount(),
    0,
  );
});

// Reject an unsuccessful preference save
test("Reject missing account preference update result", async (t) => {
  t.mock.method(
    AccountPreference,
    "findOneAndUpdate",
    () => createMockQuery(null),
  );

  await assert.rejects(
    updateAccountPreferences(
      userId,
      {
        charging: {
          searchRadiusKm: 20,
        },
      },
    ),

    /Unable to save account preferences/,
  );
});
