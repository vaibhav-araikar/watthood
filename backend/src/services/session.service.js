import mongoose from "mongoose";

import User from "../models/user.model.js";
import AuthSession from "../models/authSession.model.js";

import {
  generateRefreshToken,
  hashRefreshToken,
  getSessionId,
  getRefreshTokenExpiry,
  MAX_SESSION_ROTATIONS,
} from "../utils/refreshToken.js";

import { generateAccessToken, ACCESS_TOKEN_EXPIRY } from "../utils/jwt.js";

// Generate authentication response
export const buildAuthResponse = (user, sessionId) => {
  const isVerified = Boolean(user.emailVerifiedAt && user.phoneVerifiedAt);

  return {
    accessToken: generateAccessToken(user._id, isVerified, sessionId),

    tokenType: "Bearer",
    expiresIn: ACCESS_TOKEN_EXPIRY,

    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,

      emailVerified: Boolean(user.emailVerifiedAt),
      phoneVerified: Boolean(user.phoneVerifiedAt),

      verificationRequired: !isVerified,
    },
  };
};

// Create a new authentication session
export const createSession = async (user, userAgent, dbSession) => {
  const sessionId = new mongoose.Types.ObjectId();

  const refreshToken = generateRefreshToken(sessionId);

  const expiresAt = getRefreshTokenExpiry();

  await AuthSession.create(
    [
      {
        _id: sessionId,
        userId: user._id,
        refreshTokenHash: hashRefreshToken(refreshToken),
        userAgent: userAgent?.slice(0, 512) || null,
        expiresAt,
      },
    ],
    {
      session: dbSession,
    },
  );

  return {
    data: buildAuthResponse(user, sessionId),
    refreshToken,
    expiresAt,
  };
};

// Revoke session if a previously consumed token is reused
const detectTokenReuse = async (sessionId, tokenHash) => {
  await AuthSession.updateOne(
    {
      _id: sessionId,
      usedTokenHashes: tokenHash,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    },
    {
      $set: {
        revokedAt: new Date(),
        revokeReason: "token_reuse",
      },
    },
  );
};

// Rotate refresh token and generate a new access token
export const refreshSession = async (refreshToken) => {
  const sessionId = getSessionId(refreshToken);

  if (!sessionId) {
    return null;
  }

  const tokenHash = hashRefreshToken(refreshToken);

  // Find active authentication session
  const session = await AuthSession.findOne({
    _id: sessionId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  }).select("+refreshTokenHash +usedTokenHashes");

  if (!session) {
    return null;
  }

  // Reject invalid or previously consumed refresh tokens
  if (session.refreshTokenHash !== tokenHash) {
    await detectTokenReuse(sessionId, tokenHash);

    return null;
  }

  // Prevent unlimited token history growth
  if (session.usedTokenHashes.length >= MAX_SESSION_ROTATIONS) {
    await AuthSession.updateOne(
      {
        _id: sessionId,
        refreshTokenHash: tokenHash,
        revokedAt: null,
      },
      {
        $set: {
          revokedAt: new Date(),
          revokeReason: "rotation_limit",
        },
      },
    );

    return null;
  }

  // Verify current user account status
  const user = await User.findById(session.userId);

  if (!user || user.accountStatus !== "active") {
    return null;
  }

  // Generate a replacement refresh token
  const newRefreshToken = generateRefreshToken(sessionId);

  const newTokenHash = hashRefreshToken(newRefreshToken);

  // Atomically rotate the refresh token
  const result = await AuthSession.updateOne(
    {
      _id: sessionId,
      refreshTokenHash: tokenHash,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    },
    {
      $set: {
        refreshTokenHash: newTokenHash,
        lastUsedAt: new Date(),
      },

      $push: {
        usedTokenHashes: tokenHash,
      },
    },
  );

  // Detect concurrent reuse of the old token
  if (result.modifiedCount !== 1) {
    await detectTokenReuse(sessionId, tokenHash);

    return null;
  }

  return {
    data: buildAuthResponse(user, sessionId),
    refreshToken: newRefreshToken,
    expiresAt: session.expiresAt,
  };
};
