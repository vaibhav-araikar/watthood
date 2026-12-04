import mongoose from "mongoose";

import User from "../models/user.model.js";
import OtpChallenge from "../models/otpChallenge.model.js";

import {
  generateOtp,
  generateChallengeId,
  hashOtp,
  compareOtp,
  getOtpExpiry,
  getOtpResendTime,
  OTP_MAX_ATTEMPTS,
} from "../utils/otp.js";

// Get verification field and destination field
const getChannelFields = (channel) => {
  if (channel === "email") {
    return {
      destinationField: "email",
      verifiedField: "emailVerifiedAt",
    };
  }

  if (channel === "phone") {
    return {
      destinationField: "phone",
      verifiedField: "phoneVerifiedAt",
    };
  }

  throw new Error("Invalid OTP channel");
};

// Generate and store a new OTP challenge
export const requestOtp = async (userId, channel) => {
  const { destinationField, verifiedField } = getChannelFields(channel);

  try {
    return await mongoose.connection.transaction(async (session) => {
      // Find active user
      const user = await User.findOne({
        _id: userId,
        accountStatus: "active",
      }).session(session);

      if (!user) {
        return { status: "account_unavailable" };
      }

      // Prevent unnecessary OTP requests
      if (user[verifiedField]) {
        return { status: "already_verified" };
      }

      // Find existing OTP challenge
      const existingChallenge = await OtpChallenge.findOne({
        userId,
        channel,
      }).session(session);

      const now = new Date();

      // Enforce resend cooldown
      if (existingChallenge && existingChallenge.resendAvailableAt > now) {
        const retryAfter = Math.ceil(
          (existingChallenge.resendAvailableAt.getTime() - now.getTime()) /
            1000,
        );

        return {
          status: "cooldown",
          retryAfter,
        };
      }

      // Generate OTP and challenge ID
      const otp = generateOtp();
      const challengeId = generateChallengeId();

      const challengeData = {
        userId,
        channel,
        destination: user[destinationField],
        challengeId,
        otpHash: hashOtp(otp, challengeId),
        attempts: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        lastSentAt: now,
        resendAvailableAt: getOtpResendTime(),
        expiresAt: getOtpExpiry(),
        consumedAt: null,
      };

      // Replace old OTP challenge or create a new one
      if (existingChallenge) {
        existingChallenge.set(challengeData);

        await existingChallenge.save({ session });
      } else {
        await OtpChallenge.create([challengeData], { session });
      }

      // Return OTP internally for delivery service
      return {
        status: "created",
        channel,
        challengeId,
        destination: challengeData.destination,
        otp,
        expiresAt: challengeData.expiresAt,
      };
    });
  } catch (error) {
    // Handle concurrent first-time OTP requests
    if (error.code === 11000) {
      return {
        status: "request_conflict",
      };
    }

    throw error;
  }
};

// Verify an existing OTP challenge
export const verifyOtp = async (userId, channel, challengeId, otp) => {
  const { destinationField, verifiedField } = getChannelFields(channel);

  return await mongoose.connection.transaction(async (session) => {
    // Find active user
    const user = await User.findOne({
      _id: userId,
      accountStatus: "active",
    }).session(session);

    if (!user) {
      return { status: "account_unavailable" };
    }

    if (user[verifiedField]) {
      return { status: "already_verified" };
    }

    // Find requested OTP challenge
    const challenge = await OtpChallenge.findOne({
      userId,
      channel,
      challengeId,
      destination: user[destinationField],
      consumedAt: null,
    })
      .select("+otpHash")
      .session(session);

    if (!challenge) {
      return { status: "invalid_challenge" };
    }

    const now = new Date();

    // Check OTP expiration
    if (challenge.expiresAt <= now) {
      return { status: "expired" };
    }

    // Check maximum verification attempts
    if (challenge.attempts >= challenge.maxAttempts) {
      return { status: "attempts_exceeded" };
    }

    // Compare submitted OTP with stored hash
    const isCorrect = compareOtp(otp, challenge.challengeId, challenge.otpHash);

    // Count every verification attempt
    challenge.attempts += 1;

    if (!isCorrect) {
      await challenge.save({ session });

      return {
        status: "invalid_otp",
        remainingAttempts: Math.max(
          0,
          challenge.maxAttempts - challenge.attempts,
        ),
      };
    }

    // Consume OTP after successful verification
    challenge.consumedAt = now;

    await challenge.save({ session });

    // Mark registered destination as verified
    user[verifiedField] = now;

    await user.save({ session });

    return {
      status: "verified",
      emailVerified: Boolean(user.emailVerifiedAt),
      phoneVerified: Boolean(user.phoneVerifiedAt),
      verificationRequired: !(user.emailVerifiedAt && user.phoneVerifiedAt),
    };
  });
};
