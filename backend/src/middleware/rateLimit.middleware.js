import { rateLimit } from "express-rate-limit";

// Limit registration requests
export const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 10,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many registration attempts. Please try again later.",
  },
});

// Limit login attempts
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 10,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  skipSuccessfulRequests: true,

  message: {
    success: false,
    message: "Too many login attempts. Please try again later.",
  },
});

// Limit refresh token requests
export const refreshLimiter = rateLimit({
  windowMs: 60 * 1000,

  limit: 30,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many refresh requests. Please try again later.",
  },
});

// Limit OTP requests from each IP address
export const otpIpLimiter = rateLimit({
  windowMs: 60 * 1000,

  limit: 60,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many requests. Please try again later",
  },
});

// Limit OTP requests per authenticated account
export const otpRequestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,

  limit: 10,

  keyGenerator: (req) => req.auth.userId,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many OTP requests. Please try again later",
  },
});

// Limit OTP verification attempts per account
export const otpVerifyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,

  limit: 25,

  keyGenerator: (req) => req.auth.userId,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many verification attempts. Please try again later",
  },
});

// Limit forgot password requests
export const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 5,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many password recovery requests. Try again later",
  },
});

// Limit password reset attempts
export const resetPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 10,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many password reset attempts. Try again later",
  },
});

// Limit session management requests
export const sessionManagementLimiter = rateLimit({
  windowMs: 60 * 1000,

  limit: 60,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many session requests. Please try again later",
  },
});

// Limit profile updates per authenticated account
export const profileUpdateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 10,

  keyGenerator: (req) => req.auth.userId,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many profile updates. Please try again later.",
  },
});

// Limit profile image changes per authenticated account
export const profileImageUpdateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 10,

  keyGenerator: (req) => req.auth.userId,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many profile image changes. Please try again later.",
  },
});

// Limit profile image retrieval per authenticated account
export const profileImageReadLimiter = rateLimit({
  windowMs: 60 * 1000,

  limit: 60,

  keyGenerator: (req) => req.auth.userId,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many image requests. Please try again later.",
  },
});

// Limit authenticated password change attempts
export const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 5,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  // Apply rate limit separately to each account
  keyGenerator: (req) => req.auth.userId,

  message: {
    success: false,
    message:
      "Too many password change attempts. Please try again after 15 minutes.",
  },
});

// Limit notification preference retrieval per authenticated account
export const notificationPreferenceReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 60,

  keyGenerator: (req) => req.auth.userId,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Too many notification preference requests. Please try again later.",
  },
});

// Limit notification preference updates per authenticated account
export const notificationPreferenceUpdateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 20,

  keyGenerator: (req) => req.auth.userId,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message:
      "Too many notification preference updates. Please try again later.",
  },
});

// Limit account preference retrieval per authenticated account
export const accountPreferenceReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 60,

  keyGenerator: (req) => req.auth.userId,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many account preference requests. Please try again later.",
  },
});

// Limit account preference updates per authenticated account
export const accountPreferenceUpdateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 20,

  keyGenerator: (req) => req.auth.userId,

  standardHeaders: "draft-8",

  legacyHeaders: false,

  message: {
    success: false,
    message: "Too many account preference updates. Please try again later.",
  },
});
