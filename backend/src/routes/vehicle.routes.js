import express from "express";

import {
  addVehicle,
  listVehicles,
  getVehicleDetails,
  editVehicle,
  removeVehicle,
  selectDefaultVehicle,
} from "../controllers/vehicle.controller.js";

import {
  authenticate,
  requireVerifiedAccount,
} from "../middleware/auth.middleware.js";

import { requireTrustedOrigin } from "../middleware/csrf.middleware.js";

import {
  vehicleReadLimiter,
  vehicleWriteLimiter,
} from "../middleware/vehicleRateLimit.middleware.js";

const router = express.Router();

// Retrieve all vehicles belonging to authenticated user
router.get(
  "/",
  authenticate,
  requireVerifiedAccount,
  vehicleReadLimiter,
  listVehicles,
);

// Register a new electric vehicle
router.post(
  "/",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  vehicleWriteLimiter,
  addVehicle,
);

// Retrieve individual vehicle information
router.get(
  "/:id",
  authenticate,
  requireVerifiedAccount,
  vehicleReadLimiter,
  getVehicleDetails,
);

// Update vehicle information
router.patch(
  "/:id",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  vehicleWriteLimiter,
  editVehicle,
);

// Archive an existing vehicle
router.delete(
  "/:id",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  vehicleWriteLimiter,
  removeVehicle,
);

// Select default electric vehicle
router.patch(
  "/:id/default",
  requireTrustedOrigin,
  authenticate,
  requireVerifiedAccount,
  vehicleWriteLimiter,
  selectDefaultVehicle,
);

export default router;
