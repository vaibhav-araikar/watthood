import express from "express";

import {
  getMyHost,
  createHost,
  updateMyHost,
  submitMyHost,
} from "../controllers/host.controller.js";

import {
  authenticate,
  requireVerifiedAccount,
  requireRoles,
} from "../middleware/auth.middleware.js";

import { requireTrustedOrigin } from "../middleware/csrf.middleware.js";

import {
  hostReadLimiter,
  hostWriteLimiter,
} from "../middleware/hostRateLimit.middleware.js";

const router = express.Router();

// Prevent caching of private host application information
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");

  next();
});

// Retrieve own host application
router.get(
  "/me",
  authenticate,
  requireVerifiedAccount,
  requireRoles("driver", "pending_host", "verified_host"),
  hostReadLimiter,
  getMyHost,
);

// Create host application draft
router.post(
  "/",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  requireRoles("driver"),
  hostWriteLimiter,
  createHost,
);

// Update existing host application draft
router.patch(
  "/me",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  requireRoles("driver"),
  hostWriteLimiter,
  updateMyHost,
);

// Submit host application for verification
router.post(
  "/me/submit",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  requireRoles("driver"),
  hostWriteLimiter,
  submitMyHost,
);

export default router;
