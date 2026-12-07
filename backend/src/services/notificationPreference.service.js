import mongoose from "mongoose";

import NotificationPreference from "../models/notificationPreference.model.js";

import {
  createDefaultNotificationPreferences,
} from "../utils/notificationPreferences.js";

import {
  validateNotificationPreferences,
} from "../validators/notificationPreference.validator.js";

// Validate notification preference owner
const assertValidUserId = (userId) => {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new Error("Invalid notification preference user ID");
  }
};

// Return only supported notification preferences
const formatPreferences = (preference) => {
  const defaults =
    createDefaultNotificationPreferences();

  for (const group of Object.keys(defaults)) {
    for (const key of Object.keys(defaults[group])) {
      const value = preference?.[group]?.[key];

      if (typeof value === "boolean") {
        defaults[group][key] = value;
      }
    }
  }

  return {
    ...defaults,

    updatedAt: preference?.updatedAt ?? null,
  };
};

// Retrieve saved notification preferences
export const getNotificationPreferences = async (
  userId,
) => {
  assertValidUserId(userId);

  const preference = await NotificationPreference
    .findOne({ userId })
    .lean();

  // Return defaults without creating a database document
  return formatPreferences(preference);
};

// Build atomic notification preference updates
const buildPreferenceUpdate = (preferences) => {
  const defaults =
    createDefaultNotificationPreferences();

  const setFields = {};

  const insertFields = {};

  // Update only explicitly provided preference fields
  for (const group of Object.keys(defaults)) {
    for (const key of Object.keys(defaults[group])) {
      const path = `${group}.${key}`;

      if (
        Object.hasOwn(
          preferences[group] ?? {},
          key,
        )
      ) {
        setFields[path] = preferences[group][key];
      } else {
        // Initialize missing fields only for new documents
        insertFields[path] = defaults[group][key];
      }
    }
  }

  const update = {
    $set: setFields,
  };

  if (Object.keys(insertFields).length > 0) {
    update.$setOnInsert = insertFields;
  }

  return update;
};

// Save selected notification preferences
export const updateNotificationPreferences = async (
  userId,
  preferences,
) => {
  assertValidUserId(userId);

  // Protect service calls with strict input validation
  const validation =
    validateNotificationPreferences(preferences);

  if (!validation.success) {
    throw new Error("Invalid notification preferences");
  }

  const update = buildPreferenceUpdate(
    validation.data,
  );

  const options = {
    upsert: true,

    returnDocument: "after",

    runValidators: true,

    setDefaultsOnInsert: false,
  };

  let preference;

  try {
    // Atomically update or create account preferences
    preference = await NotificationPreference
      .findOneAndUpdate(
        { userId },
        update,
        options,
      )
      .lean();
  } catch (error) {
    // Handle concurrent first-time preference creation
    if (
      error.code !== 11000 ||
      error.keyPattern?.userId !== 1
    ) {
      throw error;
    }

    // Retry against the document created by another request
    preference = await NotificationPreference
      .findOneAndUpdate(
        { userId },
        {
          $set: update.$set,
        },
        {
          ...options,

          upsert: false,
        },
      )
      .lean();
  }

  if (!preference) {
    throw new Error(
      "Unable to save notification preferences",
    );
  }

  return formatPreferences(preference);
};

// Restore default notification preferences
export const resetNotificationPreferences = async (
  userId,
) => {
  const defaults =
    createDefaultNotificationPreferences();

  return updateNotificationPreferences(
    userId,
    defaults,
  );
};
