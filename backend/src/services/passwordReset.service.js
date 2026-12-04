import mongoose from "mongoose";

import User from "../models/user.model.js";
import AuthSession from "../models/authSession.model.js";
import PasswordReset from "../models/passwordReset.model.js";
import OtpChallenge from "../models/otpChallenge.model.js";

import { hashPassword } from "../utils/password.js";

import {
  generateResetToken,
  hashResetToken,
  getResetTokenExpiry,
  RESET_REQUEST_COOLDOWN,
} from "../utils/passwordReset.js";

import {
  deliverPasswordResetToken,
  isDevelopmentResetAllowed,
} from "./passwordResetDelivery.service.js";

// Request a password reset token
export const requestPasswordReset = async (email) => {
  // Find account with verified email
  const user = await User.findOne({
    email,
    accountStatus: "active",
    emailVerifiedAt: { $ne: null },
  });

  if (!user || !isDevelopmentResetAllowed(user)) {
    return;
  }

  const now = new Date();

  const cooldownTime = new Date(now.getTime() - RESET_REQUEST_COOLDOWN);

  // Generate a secure reset token
  const token = generateResetToken();

  try {
    // Create or replace reset token after cooldown
    await PasswordReset.findOneAndUpdate(
      {
        userId: user._id,
        lastRequestedAt: { $lte: cooldownTime },
      },
      {
        $set: {
          userId: user._id,
          email: user.email,
          tokenHash: hashResetToken(token),
          expiresAt: getResetTokenExpiry(),
          consumedAt: null,
          lastRequestedAt: now,
        },
      },
      {
        upsert: true,
        returnDocument: "after",
        runValidators: true,
      },
    );
  } catch (error) {
    // Reject concurrent requests or requests during cooldown
    if (error.code === 11000) {
      return;
    }

    throw error;
  }

  // Deliver reset token after database operation
  deliverPasswordResetToken(user, token);
};

// Reset password using a valid reset token
export const resetUserPassword = async (token, newPassword) => {
  const tokenHash = hashResetToken(token);

  // Check token before expensive password hashing
  const existingReset = await PasswordReset.findOne({
    tokenHash,
    consumedAt: null,
    expiresAt: { $gt: new Date() },
  });

  if (!existingReset) {
    return false;
  }

  // Generate new password hash
  const passwordHash = await hashPassword(newPassword);

  return await mongoose.connection.transaction(async (session) => {
    const now = new Date();

    // Atomically consume the reset token
    const resetRecord = await PasswordReset.findOneAndUpdate(
      {
        tokenHash,
        consumedAt: null,
        expiresAt: { $gt: now },
      },
      {
        $set: {
          consumedAt: now,
        },
      },
      {
        session,
        returnDocument: "after",
      },
    );

    if (!resetRecord) {
      return false;
    }

    // Find the associated active account
    const user = await User.findOne({
      _id: resetRecord.userId,
      email: resetRecord.email,
      emailVerifiedAt: { $ne: null },
      accountStatus: "active",
    }).session(session);

    if (!user || !isDevelopmentResetAllowed(user)) {
      return false;
    }

    // Update account password
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          passwordHash,
        },
        $inc: {
          __v: 1,
        },
      },
      { session },
    );

    // Revoke all existing authentication sessions
    await AuthSession.updateMany(
      {
        userId: user._id,
        revokedAt: null,
      },
      {
        $set: {
          revokedAt: now,
          revokeReason: "password_reset",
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

    return true;
  });
};
