import mongoose from "mongoose";

import User from "../models/user.model.js";
import AuthSession from "../models/authSession.model.js";
import PasswordReset from "../models/passwordReset.model.js";
import OtpChallenge from "../models/otpChallenge.model.js";

import {
  hashPassword,
  comparePassword,
} from "../utils/password.js";

// Find the active session belonging to the authenticated user
const getActiveSessionFilter = (userId, sessionId) => ({
  _id: sessionId,
  userId,
  revokedAt: null,
  expiresAt: { $gt: new Date() },
});

// Change password for an authenticated account
export const changeUserPassword = async ({
  userId,
  sessionId,
  currentPassword,
  newPassword,
}) => {
  // Verify current authentication session
  const activeSession = await AuthSession.exists(
    getActiveSessionFilter(userId, sessionId),
  );

  if (!activeSession) {
    return {
      success: false,
      code: "SESSION_INVALID",
    };
  }

  // Find active account with verified email
  const user = await User.findOne({
    _id: userId,
    accountStatus: "active",
    emailVerifiedAt: { $ne: null },
  }).select("+passwordHash");

  if (!user) {
    return {
      success: false,
      code: "ACCOUNT_UNAVAILABLE",
    };
  }

  // Verify current password
  const isPasswordCorrect = await comparePassword(
    currentPassword,
    user.passwordHash,
  );

  if (!isPasswordCorrect) {
    return {
      success: false,
      code: "INVALID_CURRENT_PASSWORD",
    };
  }

  // Prevent reusing the current password
  if (currentPassword === newPassword) {
    return {
      success: false,
      code: "PASSWORD_REUSED",
    };
  }

  // Generate new password hash before starting transaction
  const passwordHash = await hashPassword(newPassword);

  // Update password and revoke sessions atomically
  return await mongoose.connection.transaction(
    async (session) => {
      const now = new Date();

      // Recheck authentication session inside transaction
      const currentSession = await AuthSession.exists(
        getActiveSessionFilter(userId, sessionId),
      ).session(session);

      if (!currentSession) {
        return {
          success: false,
          code: "SESSION_INVALID",
        };
      }

      // Update password only if the original hash is unchanged
      const result = await User.updateOne(
        {
          _id: user._id,
          passwordHash: user.passwordHash,
          accountStatus: "active",
          emailVerifiedAt: { $ne: null },
        },
        {
          $set: {
            passwordHash,
          },

          $inc: {
            __v: 1,
          },
        },
        {
          session,
          runValidators: true,
        },
      );

      // Prevent concurrent password modifications
      if (result.modifiedCount !== 1) {
        return {
          success: false,
          code: "PASSWORD_CHANGE_CONFLICT",
        };
      }

      // Revoke all existing authentication sessions
      const revokedSessions = await AuthSession.updateMany(
        {
          userId: user._id,
          revokedAt: null,
        },
        {
          $set: {
            revokedAt: now,
            revokeReason: "password_change",
          },
        },
        {
          session,
          runValidators: true,
        },
      );

      // Abort transaction if current session was not available
      if (revokedSessions.matchedCount === 0) {
        throw new Error(
          "Unable to revoke authentication sessions",
        );
      }

      // Invalidate outstanding password reset tokens
      await PasswordReset.updateMany(
        {
          userId: user._id,
          consumedAt: null,
        },
        {
          $set: {
            consumedAt: now,
          },
        },
        { session },
      );

      // Invalidate outstanding verification challenges
      await OtpChallenge.deleteMany(
        {
          userId: user._id,
        },
        { session },
      );

      // Return only safe password change information
      return {
        success: true,
      };
    },
  );
};
