import {
  changePasswordSchema,
} from "../validators/changePassword.validator.js";

import {
  changeUserPassword,
} from "../services/changePassword.service.js";

import {
  clearRefreshCookie,
} from "../utils/cookies.js";

// Handle authenticated password change request
export const changePassword = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    // Validate password change request
    const result = changePasswordSchema.safeParse(
      req.body,
    );

    if (!result.success) {
      const errors = result.error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }));

      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors,
      });
    }

    const {
      currentPassword,
      newPassword,
    } = result.data;

    // Change password using authenticated account information
    const response = await changeUserPassword({
      userId: req.auth.userId,
      sessionId: req.auth.sessionId,
      currentPassword,
      newPassword,
    });

    // Handle unsuccessful password change
    if (!response.success) {
      switch (response.code) {
        case "INVALID_CURRENT_PASSWORD":
          return res.status(400).json({
            success: false,
            message: "Current password is incorrect",
          });

        case "PASSWORD_REUSED":
          return res.status(400).json({
            success: false,
            message:
              "New password must be different from current password",
          });

        case "SESSION_INVALID":
          return res.status(401).json({
            success: false,
            message: "Session expired or revoked",
          });

        case "ACCOUNT_UNAVAILABLE":
          return res.status(401).json({
            success: false,
            message: "Account unavailable",
          });

        case "PASSWORD_CHANGE_CONFLICT":
          return res.status(409).json({
            success: false,
            message:
              "Account information has changed. Please sign in again.",
          });

        default:
          throw new Error("Password change failed");
      }
    }

    // Clear refresh cookie after successful session revocation
    clearRefreshCookie(res);

    // Require fresh login with updated password
    return res.status(200).json({
      success: true,
      message:
        "Password changed successfully. Please sign in again.",
      data: {
        requiresLogin: true,
      },
    });
  } catch (error) {
    next(error);
  }
};
