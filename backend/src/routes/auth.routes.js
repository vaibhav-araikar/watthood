import express from "express";

import { register, login, refresh } from "../controllers/auth.controller.js";

import {
  sendOtp,
  confirmOtp,
  requireDevelopmentOtp,
} from "../controllers/otp.controller.js";

import {
  registerLimiter,
  loginLimiter,
  refreshLimiter,
  otpIpLimiter,
  otpRequestLimiter,
  otpVerifyLimiter,
} from "../middleware/rateLimit.middleware.js";

import { requireTrustedOrigin } from "../middleware/csrf.middleware.js";

import { authenticate } from "../middleware/auth.middleware.js";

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

export default router;
