import rateLimit from "express-rate-limit";

// Limit charger reads per authenticated account
export const chargerReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 120,

  standardHeaders: true,

  legacyHeaders: false,

  keyGenerator: (req) => req.auth.userId.toString(),

  message: {
    success: false,
    message: "Too many charger requests. Please try again later.",
  },
});

// Limit charger modifications per authenticated account
export const chargerWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 30,

  standardHeaders: true,

  legacyHeaders: false,

  keyGenerator: (req) => req.auth.userId.toString(),

  message: {
    success: false,
    message: "Too many charger updates. Please try again later.",
  },
});
