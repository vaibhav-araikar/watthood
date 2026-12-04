import express from "express";

import { register, login, refresh } from "../controllers/auth.controller.js";

import {
  sendOtp,
  confirmOtp,
  requireDevelopmentOtp,
} from "../controllers/otp.controller.js";

import {
  forgotPassword,
  resetPassword,
  requireDevelopmentRecovery,
} from "../controllers/passwordReset.controller.js";

import {
  getProfile,
  getUserPermissions,
} from "../controllers/profile.controller.js";

import {
  logout,
  logoutAll,
  listSessions,
  revokeSession,
} from "../controllers/deviceSession.controller.js";

import {
  registerLimiter,
  loginLimiter,
  refreshLimiter,
  otpIpLimiter,
  otpRequestLimiter,
  otpVerifyLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
  sessionManagementLimiter,
} from "../middleware/rateLimit.middleware.js";

import { requireTrustedOrigin } from "../middleware/csrf.middleware.js";

import {
  authenticate,
  requireVerifiedAccount,
  requireRoles,
} from "../middleware/auth.middleware.js";

const router = express.Router();

// User registration route
router.post("/register", registerLimiter, register);

// User login route
router.post("/login", requireTrustedOrigin, loginLimiter, login);

// Refresh authentication session
router.post("/refresh", requireTrustedOrigin, refreshLimiter, refresh);

// Request or resend verification OTP
router.post(
  "/otp/request",
  otpIpLimiter,
  authenticate,
  requireDevelopmentOtp,
  otpRequestLimiter,
  sendOtp,
);

// Verify email or mobile OTP
router.post(
  "/otp/verify",
  otpIpLimiter,
  authenticate,
  requireDevelopmentOtp,
  otpVerifyLimiter,
  confirmOtp,
);

// Request password reset token
router.post(
  "/forgot-password",
  requireTrustedOrigin,
  requireDevelopmentRecovery,
  forgotPasswordLimiter,
  forgotPassword,
);

// Reset account password
router.post(
  "/reset-password",
  requireTrustedOrigin,
  requireDevelopmentRecovery,
  resetPasswordLimiter,
  resetPassword,
);

// Get authenticated user profile
router.get("/me", authenticate, getProfile);

// Get verified account permissions
router.get(
  "/permissions",
  authenticate,
  requireVerifiedAccount,
  requireRoles("driver", "pending_host", "verified_host"),
  getUserPermissions,
);

// Logout current browser
router.post("/logout", requireTrustedOrigin, sessionManagementLimiter, logout);

// Logout all devices
router.post(
  "/logout-all",
  requireTrustedOrigin,
  sessionManagementLimiter,
  authenticate,
  logoutAll,
);

// Get active login sessions
router.get("/sessions", sessionManagementLimiter, authenticate, listSessions);

// Revoke a particular login session
router.delete(
  "/sessions/:sessionId",
  requireTrustedOrigin,
  sessionManagementLimiter,
  authenticate,
  revokeSession,
);

export default router;
