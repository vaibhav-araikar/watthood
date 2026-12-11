import { registerSchema, loginSchema } from "../validators/auth.validator.js";

import { registerUser, loginUser } from "../services/auth.service.js";

import { refreshSession } from "../services/session.service.js";

import {
  REFRESH_COOKIE_NAME,
  setRefreshCookie,
  clearRefreshCookie,
} from "../utils/cookies.js";

import { getSessionId } from "../utils/refreshToken.js";

import { assertAllowedEmail } from "../utils/emailPolicy.js";

// Handle user registration request
export const register = async (req, res, next) => {
  try {
    // Validate incoming registration data
    const result = registerSchema.safeParse(req.body);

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

    // Validate email before creating a new account
    await assertAllowedEmail(result.data.email);

    // Register user through authentication service
    const user = await registerUser(result.data);

    return res.status(201).json({
      success: true,
      message: "Test account created. Verification pending.",
      data: {
        user,
      },
    });
  } catch (error) {
    // Handle email policy validation failures
    const emailPolicyStatuses = {
      INVALID_EMAIL_DOMAIN: 400,
      DISPOSABLE_EMAIL: 400,
      EMAIL_DOMAIN_NOT_ACCEPTING_MAIL: 400,
      EMAIL_DNS_UNAVAILABLE: 503,
    };

    if (Object.hasOwn(emailPolicyStatuses, error.code)) {
      return res.status(emailPolicyStatuses[error.code]).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }

    // Handle duplicate email or phone number
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Unable to register with these details",
      });
    }

    // Forward unexpected errors
    next(error);
  }
};

// Handle user login request
export const login = async (req, res, next) => {
  try {
    // Prevent caching of authentication responses
    res.set("Cache-Control", "no-store");

    // Validate incoming login data
    const result = loginSchema.safeParse(req.body);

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

    // Authenticate user
    const session = await loginUser(result.data, req.get("User-Agent"));

    if (!session) {
      return res.status(401).json({
        success: false,
        message: "Invalid login credentials",
      });
    }

    // Store refresh token in HttpOnly cookie
    setRefreshCookie(res, session.refreshToken, session.expiresAt);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: session.data,
    });
  } catch (error) {
    // Forward unexpected errors
    next(error);
  }
};

// Refresh existing authentication session
export const refresh = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");

    // Read refresh token from cookie
    const refreshToken = req.cookies[REFRESH_COOKIE_NAME];

    const expectedSessionId = req.body?.expectedSessionId;

    // Validate session identity when provided
    if (expectedSessionId !== undefined) {
      if (
        typeof expectedSessionId !== "string" ||
        !/^[a-f0-9]{24}$/.test(expectedSessionId)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid session identity",
        });
      }

      const cookieSessionId = getSessionId(refreshToken);

      // Prevent stale tabs from refreshing another session
      if (cookieSessionId && cookieSessionId !== expectedSessionId) {
        return res.status(409).json({
          success: false,
          code: "SESSION_MISMATCH",
          message: "Your browser session has changed",
        });
      }
    }

    const session = await refreshSession(refreshToken);

    if (!session) {
      clearRefreshCookie(res);

      return res.status(401).json({
        success: false,
        message: "Session expired or invalid. Please login again.",
      });
    }

    // Replace old refresh token cookie
    setRefreshCookie(res, session.refreshToken, session.expiresAt);

    return res.status(200).json({
      success: true,
      message: "Session refreshed successfully",
      data: session.data,
    });
  } catch (error) {
    next(error);
  }
};
