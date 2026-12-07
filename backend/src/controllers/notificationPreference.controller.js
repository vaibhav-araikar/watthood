import {
  getNotificationPreferences,
  updateNotificationPreferences,
  resetNotificationPreferences,
} from "../services/notificationPreference.service.js";

import {
  validateNotificationPreferences,
} from "../validators/notificationPreference.validator.js";

// Retrieve authenticated user's notification preferences
export const getPreferences = async (
  req,
  res,
  next,
) => {
  res.set("Cache-Control", "no-store");

  try {
    const preferences =
      await getNotificationPreferences(
        req.auth.userId,
      );

    return res.status(200).json({
      success: true,

      message:
        "Notification preferences fetched successfully",

      data: {
        preferences,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Update authenticated user's notification preferences
export const updatePreferences = async (
  req,
  res,
  next,
) => {
  res.set("Cache-Control", "no-store");

  try {
    const validation =
      validateNotificationPreferences(req.body);

    // Reject invalid preference updates
    if (!validation.success) {
      return res.status(400).json({
        success: false,

        message: "Invalid notification preferences",

        errors: validation.errors,
      });
    }

    const preferences =
      await updateNotificationPreferences(
        req.auth.userId,
        validation.data,
      );

    return res.status(200).json({
      success: true,

      message:
        "Notification preferences updated successfully",

      data: {
        preferences,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Restore authenticated user's default preferences
export const resetPreferences = async (
  req,
  res,
  next,
) => {
  res.set("Cache-Control", "no-store");

  try {
    const preferences =
      await resetNotificationPreferences(
        req.auth.userId,
      );

    return res.status(200).json({
      success: true,

      message:
        "Notification preferences reset successfully",

      data: {
        preferences,
      },
    });
  } catch (error) {
    next(error);
  }
};
