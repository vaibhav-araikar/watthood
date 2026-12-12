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

import { changePassword } from "../controllers/changePassword.controller.js";

import {
  getProfile,
  updateProfile,
  getUserPermissions,
} from "../controllers/profile.controller.js";

import {
  requireDevelopmentImageStorage,
  uploadAndReplaceProfileImage,
  getProfileImage,
  deleteProfileImage,
} from "../controllers/profileImage.controller.js";

import {
  logout,
  logoutAll,
  logoutOthers,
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
  profileUpdateLimiter,
  profileImageUpdateLimiter,
  profileImageReadLimiter,
  changePasswordLimiter,
  notificationPreferenceReadLimiter,
  notificationPreferenceUpdateLimiter,
  accountPreferenceReadLimiter,
  accountPreferenceUpdateLimiter,
} from "../middleware/rateLimit.middleware.js";

import { requireTrustedOrigin } from "../middleware/csrf.middleware.js";

import {
  authenticate,
  requireVerifiedAccount,
  requireRoles,
} from "../middleware/auth.middleware.js";

import {
  getPreferences,
  updatePreferences,
  resetPreferences,
} from "../controllers/notificationPreference.controller.js";

import {
  getPreferences as getAccountPreferences,
  updatePreferences as updateAccountPreferences,
  resetPreferences as resetAccountPreferences,
} from "../controllers/accountPreference.controller.js";

import emailChangeRoutes from "./emailChange.routes.js";

const router = express.Router();

// Change registered email through password and two mailbox codes
router.use("/email-change", emailChangeRoutes);

// User registration route
router.post("/register", registerLimiter, register);

// User login route
router.post("/login", requireTrustedOrigin, loginLimiter, login);

// Refresh authentication session
router.post("/refresh", requireTrustedOrigin, refreshLimiter, refresh);

// Request or resend email verification OTP
router.post(
  "/otp/request",
  otpIpLimiter,
  authenticate,
  requireDevelopmentOtp,
  otpRequestLimiter,
  sendOtp,
);

// Verify email OTP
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

// Change authenticated account password
router.post(
  "/change-password",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  changePasswordLimiter,
  changePassword,
);

// Get authenticated user profile
router.get("/me", authenticate, getProfile);

// Update authenticated user profile
router.patch(
  "/me",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  profileUpdateLimiter,
  updateProfile,
);

// Upload or replace profile image
router.post(
  "/profile-image",
  requireTrustedOrigin,
  requireDevelopmentImageStorage,
  authenticate,
  requireVerifiedAccount,
  profileImageUpdateLimiter,
  uploadAndReplaceProfileImage,
);

// Retrieve authenticated user's profile image
router.get(
  "/profile-image",
  requireDevelopmentImageStorage,
  authenticate,
  requireVerifiedAccount,
  profileImageReadLimiter,
  getProfileImage,
);

// Remove authenticated user's profile image
router.delete(
  "/profile-image",
  requireTrustedOrigin,
  requireDevelopmentImageStorage,
  authenticate,
  requireVerifiedAccount,
  profileImageUpdateLimiter,
  deleteProfileImage,
);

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

// Logout all other devices
router.post(
  "/logout-others",
  requireTrustedOrigin,
  sessionManagementLimiter,
  authenticate,
  requireVerifiedAccount,
  logoutOthers,
);

// Get active login sessions
router.get(
  "/sessions",
  sessionManagementLimiter,
  authenticate,
  requireVerifiedAccount,
  listSessions,
);

// Revoke a particular login session
router.delete(
  "/sessions/:sessionId",
  requireTrustedOrigin,
  sessionManagementLimiter,
  authenticate,
  requireVerifiedAccount,
  revokeSession,
);

// Get authenticated user's notification preferences
router.get(
  "/notification-preferences",
  authenticate,
  requireVerifiedAccount,
  notificationPreferenceReadLimiter,
  getPreferences,
);

// Update authenticated user's notification preferences
router.patch(
  "/notification-preferences",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  notificationPreferenceUpdateLimiter,
  updatePreferences,
);

// Restore authenticated user's default notification preferences
router.post(
  "/notification-preferences/reset",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  notificationPreferenceUpdateLimiter,
  resetPreferences,
);

// Get authenticated user's account preferences
router.get(
  "/account-preferences",
  authenticate,
  requireVerifiedAccount,
  accountPreferenceReadLimiter,
  getAccountPreferences,
);

// Update authenticated user's account preferences
router.patch(
  "/account-preferences",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  accountPreferenceUpdateLimiter,
  updateAccountPreferences,
);

// Restore authenticated user's default account preferences
router.post(
  "/account-preferences/reset",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  accountPreferenceUpdateLimiter,
  resetAccountPreferences,
);

export default router;
