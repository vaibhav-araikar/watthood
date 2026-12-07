import mongoose from "mongoose";

import User from "../models/user.model.js";
import AuthSession from "../models/authSession.model.js";

import { getSessionId, hashRefreshToken } from "../utils/refreshToken.js";
import { getDeviceInfo } from "../utils/deviceInfo.js";

// Validate authentication session ID
export const isValidSessionId = (sessionId) => {
  return typeof sessionId === "string" && /^[a-f0-9]{24}$/.test(sessionId);
};

// Return only safe session information
export const formatSession = (session, currentSessionId) => {
  return {
    id: session._id.toString(),

    userAgent: session.userAgent,

    device: getDeviceInfo(session.userAgent),

    createdAt: session.createdAt,

    lastUsedAt: session.lastUsedAt,

    expiresAt: session.expiresAt,

    isCurrent: session._id.toString() === currentSessionId,
  };
};

// Revoke current browser session using refresh token
export const logoutCurrentSession = async (refreshToken) => {
  const sessionId = getSessionId(refreshToken);

  if (!sessionId) {
    return;
  }

  const tokenHash = hashRefreshToken(refreshToken);

  await AuthSession.updateOne(
    {
      _id: sessionId,

      revokedAt: null,

      expiresAt: { $gt: new Date() },

      $or: [{ refreshTokenHash: tokenHash }, { usedTokenHashes: tokenHash }],
    },
    {
      $set: {
        revokedAt: new Date(),
        revokeReason: "logout",
      },
    },
  );
};

// Get active sessions belonging to authenticated user
// Get active sessions belonging to authenticated user
export const getActiveSessions = async (userId, currentSessionId) => {
  const now = new Date();

  const activeSessionFilter = {
    userId,
    revokedAt: null,
    expiresAt: { $gt: now },
  };

  // Retrieve current authentication session first
  const currentSession = await AuthSession.findOne({
    ...activeSessionFilter,
    _id: currentSessionId,
  })
    .select("_id userAgent createdAt lastUsedAt expiresAt")
    .lean();

  // Retrieve remaining active sessions
  const otherSessions = await AuthSession.find({
    ...activeSessionFilter,
    _id: { $ne: currentSessionId },
  })
    .select("_id userAgent createdAt lastUsedAt expiresAt")
    .sort({ lastUsedAt: -1, _id: -1 })
    .limit(currentSession ? 99 : 100)
    .lean();

  // Always prioritize the current authentication session
  const sessions = currentSession
    ? [currentSession, ...otherSessions]
    : otherSessions;

  return sessions.map((session) => formatSession(session, currentSessionId));
};

// Revoke a specific session belonging to authenticated user
export const revokeDeviceSession = async (userId, sessionId) => {
  if (!isValidSessionId(sessionId)) {
    return false;
  }

  const result = await AuthSession.updateOne(
    {
      _id: sessionId,
      userId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    },
    {
      $set: {
        revokedAt: new Date(),
        revokeReason: "logout",
      },
    },
  );

  return result.modifiedCount === 1;
};

// Revoke all active sessions belonging to authenticated user
export const logoutAllSessions = async (userId, currentSessionId) => {
  return await mongoose.connection.transaction(async (session) => {
    // Coordinate with concurrent login and password reset
    const userResult = await User.updateOne(
      {
        _id: userId,
        accountStatus: "active",
      },
      {
        $inc: {
          __v: 1,
        },
      },
      { session },
    );

    if (userResult.modifiedCount !== 1) {
      return null;
    }

    // Verify current session is still active
    const currentSession = await AuthSession.findOne({
      _id: currentSessionId,
      userId,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    }).session(session);

    if (!currentSession) {
      return null;
    }

    // Revoke every active session
    const result = await AuthSession.updateMany(
      {
        userId,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      },
      {
        $set: {
          revokedAt: new Date(),
          revokeReason: "logout_all",
        },
      },
      { session },
    );

    return result.modifiedCount;
  });
};

// Revoke all other active sessions while preserving current session
export const logoutOtherSessions = async (userId, currentSessionId) => {
  if (!isValidSessionId(currentSessionId)) {
    return null;
  }

  const invalidSessionError = new Error("Current session is no longer active");

  try {
    return await mongoose.connection.transaction(async (session) => {
      // Coordinate with concurrent login and password changes
      const userResult = await User.updateOne(
        {
          _id: userId,
          accountStatus: "active",
          emailVerifiedAt: { $ne: null },
        },
        {
          $inc: {
            __v: 1,
          },
        },
        { session },
      );

      if (userResult.modifiedCount !== 1) {
        return null;
      }

      const now = new Date();

      // Verify and lock the current authentication session
      const currentSessionResult = await AuthSession.updateOne(
        {
          _id: currentSessionId,
          userId,
          revokedAt: null,
          expiresAt: { $gt: now },
        },
        {
          $inc: {
            __v: 1,
          },
        },
        { session },
      );

      // Abort transaction if current session is invalid
      if (currentSessionResult.modifiedCount !== 1) {
        throw invalidSessionError;
      }

      // Revoke all active sessions except the current session
      const result = await AuthSession.updateMany(
        {
          userId,
          _id: { $ne: currentSessionId },
          revokedAt: null,
          expiresAt: { $gt: now },
        },
        {
          $set: {
            revokedAt: now,
            revokeReason: "logout_all",
          },
        },
        {
          session,
          runValidators: true,
        },
      );

      return result.modifiedCount;
    });
  } catch (error) {
    if (error === invalidSessionError) {
      return null;
    }

    throw error;
  }
};
