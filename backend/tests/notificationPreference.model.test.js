import test from "node:test";

import assert from "node:assert/strict";

import mongoose from "mongoose";

import NotificationPreference from "../src/models/notificationPreference.model.js";

import {
  createDefaultNotificationPreferences,
} from "../src/utils/notificationPreferences.js";

// Verify default notification preferences
test("Generate default notification preferences", () => {
  const preferences = createDefaultNotificationPreferences();

  assert.deepEqual(preferences.channels, {
    inApp: true,
    email: true,
    push: false,
  });

  assert.deepEqual(preferences.categories, {
    bookingUpdates: true,
    chargingUpdates: true,
    nearbyChargingOpportunities: true,
    paymentUpdates: true,
    offersAndPromotions: false,
    productUpdates: false,
  });
});

// Verify independent default preference objects
test("Generate independent notification preference objects", () => {
  const first = createDefaultNotificationPreferences();

  const second = createDefaultNotificationPreferences();

  first.channels.email = false;

  first.categories.productUpdates = true;

  assert.equal(second.channels.email, true);

  assert.equal(second.categories.productUpdates, false);
});

// Verify schema applies default preferences
test("Apply notification preference schema defaults", async () => {
  const preference = new NotificationPreference({
    userId: new mongoose.Types.ObjectId(),
  });

  await preference.validate();

  const defaults = createDefaultNotificationPreferences();

  assert.deepEqual(
    preference.channels.toObject(),
    defaults.channels,
  );

  assert.deepEqual(
    preference.categories.toObject(),
    defaults.categories,
  );
});

// Verify explicit user preferences are preserved
test("Preserve custom notification preferences", async () => {
  const preference = new NotificationPreference({
    userId: new mongoose.Types.ObjectId(),

    channels: {
      email: false,
      push: true,
    },

    categories: {
      productUpdates: true,
    },
  });

  await preference.validate();

  assert.equal(preference.channels.email, false);

  assert.equal(preference.channels.push, true);

  assert.equal(preference.channels.inApp, true);

  assert.equal(preference.categories.productUpdates, true);

  assert.equal(preference.categories.bookingUpdates, true);
});

// Reject missing notification preference owner
test("Reject missing notification preference user ID", async () => {
  const preference = new NotificationPreference();

  await assert.rejects(
    preference.validate(),
    /userId/,
  );
});

// Reject invalid notification preference owner
test("Reject invalid notification preference user ID", async () => {
  const preference = new NotificationPreference({
    userId: "invalid-user-id",
  });

  await assert.rejects(
    preference.validate(),
    /userId/,
  );
});

// Verify notification preference ownership index
test("Define unique notification preference user index", () => {
  const indexes = NotificationPreference.schema.indexes();

  const uniqueUserIndex = indexes.some(
    ([fields, options]) =>
      fields.userId === 1 &&
      options.unique === true,
  );

  assert.equal(uniqueUserIndex, true);
});

// Verify nested documents do not contain unnecessary IDs
test("Exclude nested notification preference IDs", () => {
  const preference = new NotificationPreference({
    userId: new mongoose.Types.ObjectId(),
  });

  assert.equal(preference.channels._id, undefined);

  assert.equal(preference.categories._id, undefined);
});

// Reject null notification preference values
test("Reject null notification preference values", async () => {
  const preference = new NotificationPreference({
    userId: new mongoose.Types.ObjectId(),

    channels: {
      email: null,
    },
  });

  await assert.rejects(
    preference.validate(),
    /channels.email/,
  );
});
