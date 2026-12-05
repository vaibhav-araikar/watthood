import {
  forgotPasswordSchema,
  resetPasswordSchema,
} from "../validators/passwordReset.validator.js";

import {
  requestPasswordReset,
  resetUserPassword,
} from "../services/passwordReset.service.js";

// Restrict simulated password recovery to local development
export const requireDevelopmentRecovery = (req, res, next) => {
  const isLocalRequest = ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
    req.socket.remoteAddress,
  );

  // Allow console and Gmail password recovery modes
  const allowedModes = ["console", "gmail_dev"];

  if (
    !isLocalRequest ||
    process.env.NODE_ENV !== "development" ||
    process.env.MONGODB_DB_NAME !== "watthood_dev" ||
    !allowedModes.includes(process.env.PASSWORD_RESET_DELIVERY_MODE)
  ) {
    return res.status(403).json({
      success: false,
      message: "Development password recovery is unavailable",
    });
  }

  next();
};

// Handle forgot password request
export const forgotPassword = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    // Validate incoming email
    const result = forgotPasswordSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid email address",
      });
    }

    // Generate password reset request
    await requestPasswordReset(result.data.email);

    // Return generic response to prevent account enumeration
    return res.status(200).json({
      success: true,
      message:
        "If an eligible account exists, password reset instructions will be sent",
    });
  } catch (error) {
    next(error);
  }
};

// Handle password reset request
export const resetPassword = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    // Validate reset token and new password
    const result = resetPasswordSchema.safeParse(req.body);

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

    const { token, newPassword } = result.data;

    // Reset account password
    const isReset = await resetUserPassword(token, newPassword);

    if (!isReset) {
      return res.status(400).json({
        success: false,
        message: "Password reset token is invalid or expired",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Password reset successful. Please login again",
    });
  } catch (error) {
    next(error);
  }
};
