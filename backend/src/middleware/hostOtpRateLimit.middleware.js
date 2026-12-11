import rateLimit from "express-rate-limit";

const options = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many host verification requests. Please try again later." },
};

// Default IP key generator includes IPv6 subnet handling
export const hostOtpIpLimiter = rateLimit({ ...options, limit: 50 });
export const hostOtpRequestLimiter = rateLimit({
  ...options, limit: 5, keyGenerator: (req) => req.auth.userId.toString(),
});
export const hostOtpVerifyLimiter = rateLimit({
  ...options, limit: 20, keyGenerator: (req) => req.auth.userId.toString(),
});
