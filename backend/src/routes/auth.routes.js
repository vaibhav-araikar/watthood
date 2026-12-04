import express from "express";

import { register, login, refresh } from "../controllers/auth.controller.js";

import {
  registerLimiter,
  loginLimiter,
  refreshLimiter,
} from "../middleware/rateLimit.middleware.js";

import { requireTrustedOrigin } from "../middleware/csrf.middleware.js";

const router = express.Router();

// User registration route
router.post("/register", registerLimiter, register);

// User login route
router.post("/login", requireTrustedOrigin, loginLimiter, login);

// Refresh authentication session
router.post("/refresh", requireTrustedOrigin, refreshLimiter, refresh);

export default router;
