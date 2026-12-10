import rateLimit from "express-rate-limit";

// Limit host application reads per account
export const hostReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 60,

  standardHeaders: true,

  legacyHeaders: false,

  keyGenerator: (req) => req.auth.userId.toString(),

  message: {
    success: false,
    message: "Too many host application requests. Please try again later.",
  },
});

// Limit host application modifications per account
export const hostWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 20,

  standardHeaders: true,

  legacyHeaders: false,

  keyGenerator: (req) => req.auth.userId.toString(),

  message: {
    success: false,
    message: "Too many host application updates. Please try again later.",
  },
});
