import {
  SUPPORTED_REDUCED_MOTION,
  SUPPORTED_TIME_ZONES,
  SUPPORTED_DISTANCE_UNITS,
  SUPPORTED_SEARCH_RADIUS_KM,
} from "../utils/accountPreferences.js";

// Define allowed account preference groups and values
const allowedPreferenceGroups = {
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

// Check whether the provided value is a plain object
const isPlainObject = (value) => {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);

  return (
    prototype === Object.prototype ||
    prototype === null
  );
};

// Validate account preference updates
export const validateAccountPreferences = (input) => {
  const errors = [];

  const data = {};

  // Reject invalid request bodies
  if (!isPlainObject(input)) {
    return {
      success: false,

      errors: [
        "Account preferences must be an object",
      ],
    };
  }

  const groups = Object.keys(input);

  // Reject empty preference updates
  if (groups.length === 0) {
    return {
      success: false,

      errors: [
        "At least one account preference is required",
      ],
    };
  }

  // Validate each provided preference group
  for (const group of groups) {
    // Reject unauthorized preference groups
    if (
      !Object.hasOwn(
        allowedPreferenceGroups,
        group,
      )
    ) {
      errors.push(
        "Unknown account preference group",
      );

      continue;
    }

    const groupValue = input[group];

    // Validate nested preference object
    if (!isPlainObject(groupValue)) {
      errors.push(
        `${group} must be an object`,
      );

      continue;
    }

    const preferenceKeys = Object.keys(groupValue);

    // Reject empty preference groups
    if (preferenceKeys.length === 0) {
      errors.push(
        `${group} must contain at least one preference`,
      );

      continue;
    }

    const allowedPreferences =
      allowedPreferenceGroups[group];

    const validatedPreferences = {};

    // Validate individual account preferences
    for (const key of preferenceKeys) {
      // Reject unknown preference fields
      if (
        !Object.hasOwn(
          allowedPreferences,
          key,
        )
      ) {
        errors.push(
          `Unknown preference in ${group}`,
        );

        continue;
      }

      const value = groupValue[key];

      const supportedValues =
        allowedPreferences[key];

      // Validate the exact value without type conversion
      if (!supportedValues.includes(value)) {
        errors.push(
          `${group}.${key} must be one of: ${supportedValues.join(", ")}`,
        );

        continue;
      }

      validatedPreferences[key] = value;
    }

    data[group] = validatedPreferences;
  }

  // Reject the complete update if any field is invalid
  if (errors.length > 0) {
    return {
      success: false,

      errors,
    };
  }

  // Return only validated account preference fields
  return {
    success: true,

    data,
  };
};
