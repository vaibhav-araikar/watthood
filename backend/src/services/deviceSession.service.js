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
export const getActiveSessions = async (userId, currentSessionId) => {
  const sessions = await AuthSession.find({
    userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .select("_id userAgent createdAt lastUsedAt expiresAt")
    .sort({ lastUsedAt: -1, _id: -1 })
    .limit(100)
    .lean();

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
