import mongoose from "mongoose";

import AccountPreference from "../models/accountPreference.model.js";

import {
  createDefaultAccountPreferences,
  SUPPORTED_REDUCED_MOTION,
  SUPPORTED_TIME_ZONES,
  SUPPORTED_DISTANCE_UNITS,
  SUPPORTED_SEARCH_RADIUS_KM,
} from "../utils/accountPreferences.js";

import {
  validateAccountPreferences,
} from "../validators/accountPreference.validator.js";

// Define supported account preference values
const supportedPreferences = {
  appearance: {
    reducedMotion: SUPPORTED_REDUCED_MOTION,
  },

  regional: {
    timeZone: SUPPORTED_TIME_ZONES,
  },

  charging: {
    distanceUnit: SUPPORTED_DISTANCE_UNITS,

    searchRadiusKm: SUPPORTED_SEARCH_RADIUS_KM,
  },
};

// Validate account preference owner
const assertValidUserId = (userId) => {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    throw new Error("Invalid account preference user ID");
  }
};

// Return only supported account preferences
const formatPreferences = (preference) => {
  const defaults =
    createDefaultAccountPreferences();

  for (const group of Object.keys(defaults)) {
    for (const key of Object.keys(defaults[group])) {
      const value = preference?.[group]?.[key];

      const allowedValues =
        supportedPreferences[group][key];

      if (allowedValues.includes(value)) {
        defaults[group][key] = value;
      }
    }
  }

  return {
    ...defaults,

    updatedAt: preference?.updatedAt ?? null,
  };
};

// Retrieve saved account preferences
export const getAccountPreferences = async (
  userId,
) => {
  assertValidUserId(userId);

  const preference = await AccountPreference
    .findOne({ userId })
    .lean();

  // Return defaults without creating a database document
  return formatPreferences(preference);
};

// Build atomic account preference updates
const buildPreferenceUpdate = (preferences) => {
  const defaults =
    createDefaultAccountPreferences();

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
        setFields[path] =
          preferences[group][key];
      } else {
        // Initialize missing fields only for new documents
        insertFields[path] =
          defaults[group][key];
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

// Save selected account preferences
export const updateAccountPreferences = async (
  userId,
  preferences,
) => {
  assertValidUserId(userId);

  // Protect direct service calls with strict validation
  const validation =
    validateAccountPreferences(preferences);

  if (!validation.success) {
    throw new Error("Invalid account preferences");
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
    preference = await AccountPreference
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
    preference = await AccountPreference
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
      "Unable to save account preferences",
    );
  }

  return formatPreferences(preference);
};

// Restore default account preferences
export const resetAccountPreferences = async (
  userId,
) => {
  const defaults =
    createDefaultAccountPreferences();

  return updateAccountPreferences(
    userId,
    defaults,
  );
};
