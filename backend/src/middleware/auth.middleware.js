import User from "../models/user.model.js";
import AuthSession from "../models/authSession.model.js";

import { verifyAccessToken } from "../utils/jwt.js";

// Authenticate user and verify active session
export const authenticate = async (req, res, next) => {
  try {
    const authorization = req.get("Authorization");

    if (!authorization?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const token = authorization.slice(7);

    let payload;

    try {
      payload = verifyAccessToken(token);
    } catch {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired access token",
      });
    }

    // Check whether authentication session is active
    const session = await AuthSession.findOne({
      _id: payload.sid,
      userId: payload.sub,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    });

    if (!session) {
      return res.status(401).json({
        success: false,
        message: "Session expired or revoked",
      });
    }

    // Find authenticated user
    const user = await User.findById(payload.sub);

    if (!user || user.accountStatus !== "active") {
      return res.status(401).json({
        success: false,
        message: "Account unavailable",
      });
    }

    // Attach authenticated user information
    req.user = user;

    req.auth = {
      userId: payload.sub,
      sessionId: payload.sid,
      scope: payload.scope,
    };

    next();
  } catch (error) {
    next(error);
  }
};

// Allow only verified accounts
export const requireVerifiedAccount = (req, res, next) => {
  if (
    req.auth?.scope !== "account" ||
    !req.user?.emailVerifiedAt ||
    !req.user?.phoneVerifiedAt
  ) {
    return res.status(403).json({
      success: false,
      message: "Email and mobile verification required",
    });
  }

  next();
};

const ACCOUNT_ROLES = ["driver", "pending_host", "verified_host"];

// Allow access only to specified user roles
export const requireRoles = (...allowedRoles) => {
  if (
    allowedRoles.length === 0 ||
    allowedRoles.some((role) => !ACCOUNT_ROLES.includes(role))
  ) {
    throw new Error("Invalid authorization role configuration");
  }

  return (req, res, next) => {
    if (!req.user || !req.auth) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to access this resource",
      });
    }

    next();
  };
};
