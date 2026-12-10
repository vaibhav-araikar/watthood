import express from "express";

import {
  addCharger,
  listChargers,
  getChargerDetails,
  editCharger,
  removeCharger,
  confirmMyChargerLocation,
  submitMyCharger,
  updateMyChargerAvailability,
} from "../controllers/charger.controller.js";

import {
  authenticate,
  requireVerifiedAccount,
  requireRoles,
} from "../middleware/auth.middleware.js";

import { requireTrustedOrigin } from "../middleware/csrf.middleware.js";

import {
  chargerReadLimiter,
  chargerWriteLimiter,
} from "../middleware/chargerRateLimit.middleware.js";

import chargerEvidenceRoutes from "./chargerEvidence.routes.js";

const router = express.Router();

// Prevent caching of private charger information
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");

  next();
});

// Retrieve chargers belonging to authenticated host
router.get(
  "/",
  authenticate,
  requireVerifiedAccount,
  requireRoles("verified_host"),
  chargerReadLimiter,
  listChargers,
);

// Register new charging equipment
router.post(
  "/",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  requireRoles("verified_host"),
  chargerWriteLimiter,
  addCharger,
);

// Retrieve individual charger information
router.get(
  "/:id",
  authenticate,
  requireVerifiedAccount,
  requireRoles("verified_host"),
  chargerReadLimiter,
  getChargerDetails,
);

// Update charger draft information
router.patch(
  "/:id",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  requireRoles("verified_host"),
  chargerWriteLimiter,
  editCharger,
);

// Archive charger draft
router.delete(
  "/:id",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  requireRoles("verified_host"),
  chargerWriteLimiter,
  removeCharger,
);

// Confirm fixed charger installation coordinates
router.post(
  "/:id/confirm-location",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  requireRoles("verified_host"),
  chargerWriteLimiter,
  confirmMyChargerLocation,
);

// Manage private charger verification evidence
router.use("/:id/evidence", chargerEvidenceRoutes);

// Submit charger for independent verification
router.post(
  "/:id/submit",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  requireRoles("verified_host"),
  chargerWriteLimiter,
  submitMyCharger,
);

// Manage approved charger availability
router.patch(
  "/:id/availability",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  requireRoles("verified_host"),
  chargerWriteLimiter,
  updateMyChargerAvailability,
);

export default router;
