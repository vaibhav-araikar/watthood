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
  getPasswordResetDeliveryMode,
} from "./passwordResetDelivery.service.js";

// Store password reset token using current account credentials
export const storePasswordResetToken = async ({
  userId,
  email,
  expectedPasswordHash,
  tokenHash,
  expiresAt,
  requestedAt,
}) => {
  const cooldownTime = new Date(requestedAt.getTime() - RESET_REQUEST_COOLDOWN);

  return await mongoose.connection.transaction(async (session) => {
    // Prevent token creation using outdated account credentials
    const currentUser = await User.findOneAndUpdate(
      {
        _id: userId,
        email,
        passwordHash: expectedPasswordHash,
        accountStatus: "active",
        emailVerifiedAt: { $ne: null },
      },
      {
        $inc: {
          __v: 1,
        },
      },
      {
        session,
        returnDocument: "after",
      },
    ).select("-passwordHash");

    if (!currentUser) {
      return null;
    }

    // Create or replace reset token after cooldown
    await PasswordReset.findOneAndUpdate(
      {
        userId,
        lastRequestedAt: { $lte: cooldownTime },
      },
      {
        $set: {
          userId,
          email,
          tokenHash,
          expiresAt,
          consumedAt: null,
          lastRequestedAt: requestedAt,
        },
      },
      {
        session,
        upsert: true,
        returnDocument: "after",
        runValidators: true,
      },
    );

    return currentUser;
  });
};

// Request a password reset token
export const requestPasswordReset = async (email) => {
  // Find account with verified email
  const user = await User.findOne({
    email,
    accountStatus: "active",
    emailVerifiedAt: { $ne: null },
  }).select("+passwordHash");

  if (!user || !getPasswordResetDeliveryMode(user)) {
    return;
  }

  const now = new Date();

  // Generate a secure reset token
  const token = generateResetToken();

  const tokenHash = hashResetToken(token);

  let currentUser;

  try {
    // Create or replace reset token after cooldown
    currentUser = await storePasswordResetToken({
      userId: user._id,
      email: user.email,
      expectedPasswordHash: user.passwordHash,
      tokenHash,
      expiresAt: getResetTokenExpiry(),
      requestedAt: now,
    });
  } catch (error) {
    // Reject concurrent requests or requests during cooldown
    if (error.code === 11000) {
      return;
    }

    throw error;
  }

  // Reject outdated account credentials
  if (!currentUser) {
    return;
  }

  // Deliver reset token after database operation
  try {
    const isDelivered = await deliverPasswordResetToken(currentUser, token);

    if (!isDelivered) {
      throw new Error("Password reset delivery failed");
    }
  } catch {
    // Invalidate only the token whose delivery failed
    await PasswordReset.updateOne(
      {
        userId: currentUser._id,
        tokenHash,
        consumedAt: null,
      },
      {
        $set: {
          consumedAt: new Date(),
        },
      },
    );

    // Never expose the reset token or recipient information
    console.error("WattHood password reset email delivery failed");

    return;
  }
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

    if (!user || !getPasswordResetDeliveryMode(user)) {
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
