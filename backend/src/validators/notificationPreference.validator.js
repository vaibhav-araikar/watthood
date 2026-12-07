import {
  DEFAULT_NOTIFICATION_CHANNELS,
  DEFAULT_NOTIFICATION_CATEGORIES,
} from "../utils/notificationPreferences.js";

// Define allowed notification preference groups
const allowedPreferenceGroups = {
  channels: DEFAULT_NOTIFICATION_CHANNELS,

  categories: DEFAULT_NOTIFICATION_CATEGORIES,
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

// Validate notification preference updates
export const validateNotificationPreferences = (
  input,
) => {
  const errors = [];

  const data = {};

  // Reject invalid request bodies
  if (!isPlainObject(input)) {
    return {
      success: false,
      errors: [
        "Notification preferences must be an object",
      ],
    };
  }

  const groups = Object.keys(input);

  // Reject empty preference updates
  if (groups.length === 0) {
    return {
      success: false,
      errors: [
        "At least one notification preference is required",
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
        "Unknown notification preference group",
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

    // Validate individual notification preferences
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

      // Accept only actual boolean values
      if (typeof value !== "boolean") {
        errors.push(
          `${group}.${key} must be a boolean`,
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

  // Return only validated preference fields
  return {
    success: true,
    data,
  };
};
