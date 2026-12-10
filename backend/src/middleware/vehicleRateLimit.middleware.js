import rateLimit from "express-rate-limit";

// Limit vehicle information requests per authenticated account
export const vehicleReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 120,

  standardHeaders: true,

  legacyHeaders: false,

  keyGenerator: (req) => req.auth.userId.toString(),

  message: {
    success: false,
    message: "Too many vehicle requests. Please try again later.",
  },
});

// Limit vehicle creation and modification requests
export const vehicleWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 30,

  standardHeaders: true,

  legacyHeaders: false,

  keyGenerator: (req) => req.auth.userId.toString(),

  message: {
    success: false,
    message: "Too many vehicle updates. Please try again later.",
  },
});
