import {
  isValidSessionId,
  logoutCurrentSession,
  getActiveSessions,
  revokeDeviceSession,
  logoutAllSessions,
  logoutOtherSessions,
} from "../services/deviceSession.service.js";

import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookie,
  clearRefreshCookieForSession,
} from "../utils/cookies.js";

import { getSessionId } from "../utils/refreshToken.js";

// Handle current browser logout
export const logout = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    // Read refresh token from cookie
    const refreshToken = req.cookies[REFRESH_COOKIE_NAME];

    // Read the session expected by the requesting browser tab
    const expectedSessionId = req.body?.expectedSessionId;

    // Reject missing or invalid session identities
    if (
      typeof expectedSessionId !== "string" ||
      !/^[a-fA-F0-9]{24}$/.test(expectedSessionId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid session identity is required",
      });
    }

    // Allow repeated logout after the cookie has been removed
    if (!refreshToken) {
      return res.status(200).json({
        success: true,
        message: "Logout successful",
      });
    }

    // Identify the session associated with the refresh cookie
    const currentSessionId = getSessionId(refreshToken);

    // Prevent stale browser tabs from logging out newer sessions
    if (currentSessionId !== expectedSessionId) {
      return res.status(409).json({
        success: false,
        code: "SESSION_MISMATCH",
        message: "Your browser session has changed",
      });
    }

    // Revoke current authentication session
    await logoutCurrentSession(refreshToken);

    // Remove refresh token cookie
    clearRefreshCookie(res);

    return res.status(200).json({
      success: true,
      message: "Logout successful",
    });
  } catch (error) {
    next(error);
  }
};

// Handle logout from all devices
export const logoutAll = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    // Revoke all authentication sessions
    const revokedCount = await logoutAllSessions(
      req.auth.userId,
      req.auth.sessionId,
    );

    if (revokedCount === null) {
      return res.status(401).json({
        success: false,
        message: "Session expired or revoked",
      });
    }

    // Remove current browser refresh token
    clearRefreshCookieForSession(req, res, req.auth.sessionId);

    return res.status(200).json({
      success: true,
      message: "Logged out from all devices",
      data: {
        revokedSessions: revokedCount,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Fetch active login sessions
export const listSessions = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    const sessions = await getActiveSessions(
      req.auth.userId,
      req.auth.sessionId,
    );

    return res.status(200).json({
      success: true,
      message: "Active sessions fetched successfully",
      data: {
        sessions,
      },
    });
  } catch (error) {
    next(error);
  }
};

// Revoke a specific login session
export const revokeSession = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    const { sessionId } = req.params;

    // Validate requested session ID
    if (!isValidSessionId(sessionId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid session ID",
      });
    }

    const isRevoked = await revokeDeviceSession(req.auth.userId, sessionId);

    if (!isRevoked) {
      return res.status(404).json({
        success: false,
        message: "Active session not found",
      });
    }

    // Clear cookie if it belongs to the revoked session
    const cookieSessionId = getSessionId(req.cookies[REFRESH_COOKIE_NAME]);

    if (cookieSessionId === sessionId) {
      clearRefreshCookie(res);
    }

    return res.status(200).json({
      success: true,
      message: "Session revoked successfully",
    });
  } catch (error) {
    next(error);
  }
};

// Handle logout from all other devices
export const logoutOthers = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    // Revoke other sessions belonging to authenticated user
    const revokedCount = await logoutOtherSessions(
      req.auth.userId,
      req.auth.sessionId,
    );

    if (revokedCount === null) {
      return res.status(401).json({
        success: false,
        message: "Session expired or revoked",
      });
    }

    // Preserve current browser refresh token
    return res.status(200).json({
      success: true,
      message:
        revokedCount === 0
          ? "No other active sessions found"
          : "Logged out from all other devices",
      data: {
        revokedSessions: revokedCount,
      },
    });
  } catch (error) {
    next(error);
  }
};
