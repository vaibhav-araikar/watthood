import {
  getAccountPreferences,
  updateAccountPreferences,
  resetAccountPreferences,
} from "../services/accountPreference.service.js";

import {
  validateAccountPreferences,
} from "../validators/accountPreference.validator.js";

// Retrieve authenticated user's account preferences
export const getPreferences = async (
  req,
  res,
  next,
) => {
  res.set("Cache-Control", "no-store");

  try {
    const preferences =
      await getAccountPreferences(
        req.auth.userId,
      );

    return res.status(200).json({
      success: true,

      message:
        "Account preferences fetched successfully",

      data: {
        preferences,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Update authenticated user's account preferences
export const updatePreferences = async (
  req,
  res,
  next,
) => {
  res.set("Cache-Control", "no-store");

  try {
    const validation =
      validateAccountPreferences(req.body);

    // Reject invalid account preference updates
    if (!validation.success) {
      return res.status(400).json({
        success: false,

        message: "Invalid account preferences",

        errors: validation.errors,
      });
    }

    const preferences =
      await updateAccountPreferences(
        req.auth.userId,
        validation.data,
      );

    return res.status(200).json({
      success: true,

      message:
        "Account preferences updated successfully",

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
      await resetAccountPreferences(
        req.auth.userId,
      );

    return res.status(200).json({
      success: true,

      message:
        "Account preferences reset successfully",

      data: {
        preferences,
      },
    });
  } catch (error) {
    next(error);
  }
};
