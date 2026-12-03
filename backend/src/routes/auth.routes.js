import express from "express";

import { register, login } from "../controllers/auth.controller.js";

import {
  registerLimiter,
  loginLimiter,
} from "../middleware/rateLimit.middleware.js";

const router = express.Router();

// User registration route
router.post("/register", registerLimiter, register);

// User login route
router.post("/login", loginLimiter, login);

export default router;
