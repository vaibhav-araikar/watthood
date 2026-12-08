import test from "node:test";

import assert from "node:assert/strict";

import mongoose from "mongoose";

import AccountPreference from "../src/models/accountPreference.model.js";

import {
  createDefaultAccountPreferences,
} from "../src/utils/accountPreferences.js";

// Verify default account preferences
test("Generate default account preferences", () => {
  const preferences =
    createDefaultAccountPreferences();

  assert.deepEqual(preferences, {
    appearance: {
      reducedMotion: "system",
    },

    regional: {
      timeZone: "Asia/Kolkata",
    },

    charging: {
      distanceUnit: "km",
      searchRadiusKm: 10,
    },
  });
});

// Verify independent default preference objects
test("Generate independent account preference objects", () => {
  const first =
    createDefaultAccountPreferences();

  const second =
    createDefaultAccountPreferences();

  first.appearance.reducedMotion = "reduce";

  first.regional.timeZone = "UTC";

  first.charging.searchRadiusKm = 50;

  assert.equal(
    second.appearance.reducedMotion,
    "system",
  );

  assert.equal(
    second.regional.timeZone,
    "Asia/Kolkata",
  );

  assert.equal(
    second.charging.searchRadiusKm,
    10,
  );
});

// Verify schema applies default account preferences
test("Apply account preference schema defaults", async () => {
  const preference = new AccountPreference({
    userId: new mongoose.Types.ObjectId(),
  });

  await preference.validate();

  const defaults =
    createDefaultAccountPreferences();

  assert.deepEqual(
    preference.appearance.toObject(),
    defaults.appearance,
  );

  assert.deepEqual(
    preference.regional.toObject(),
    defaults.regional,
  );

  assert.deepEqual(
    preference.charging.toObject(),
    defaults.charging,
  );
});

// Verify explicitly selected preferences
test("Preserve custom account preferences", async () => {
  const preference = new AccountPreference({
    userId: new mongoose.Types.ObjectId(),

    appearance: {
      reducedMotion: "reduce",
    },

    regional: {
      timeZone: "UTC",
    },

    charging: {
      distanceUnit: "mi",
      searchRadiusKm: 20,
    },
  });

  await preference.validate();

  assert.equal(
    preference.appearance.reducedMotion,
    "reduce",
  );

  assert.equal(
    preference.regional.timeZone,
    "UTC",
  );

  assert.equal(
    preference.charging.distanceUnit,
    "mi",
  );

  assert.equal(
    preference.charging.searchRadiusKm,
    20,
  );
});

// Reject missing or invalid account owners
test("Reject invalid account preference owners", async () => {
  for (const userId of [
    undefined,
    null,
    "invalid-user-id",
  ]) {
    const preference =
      new AccountPreference({ userId });

    await assert.rejects(
      preference.validate(),
      /userId/,
    );
  }
});

// Reject unsupported account preference values
test("Reject unsupported account preferences", async () => {
  const invalidPreferences = [
    {
      appearance: {
        reducedMotion: "always-animate",
      },
    },

    {
      regional: {
        timeZone: "invalid-zone",
      },
    },

    {
      charging: {
        distanceUnit: "invalid-unit",
      },
    },

    {
      charging: {
        searchRadiusKm: 1000,
      },
    },

    {
      charging: {
        searchRadiusKm: -10,
      },
    },

    {
      charging: {
        searchRadiusKm: 10.5,
      },
    },

    {
      charging: {
        searchRadiusKm: null,
      },
    },
  ];

  for (const preferences of invalidPreferences) {
    const preference = new AccountPreference({
      userId: new mongoose.Types.ObjectId(),

      ...preferences,
    });

    await assert.rejects(
      preference.validate(),
    );
  }
});

// Verify unique account preference ownership index
test("Define unique account preference user index", () => {
  const indexes =
    AccountPreference.schema.indexes();

  const uniqueUserIndex = indexes.some(
    ([fields, options]) =>
      fields.userId === 1 &&
      options.unique === true,
  );

  assert.equal(uniqueUserIndex, true);
});

// Verify nested preferences exclude unnecessary IDs
test("Exclude nested account preference IDs", () => {
  const preference = new AccountPreference({
    userId: new mongoose.Types.ObjectId(),
  });

  assert.equal(
    preference.appearance._id,
    undefined,
  );

  assert.equal(
    preference.regional._id,
    undefined,
  );

  assert.equal(
    preference.charging._id,
    undefined,
  );
});
