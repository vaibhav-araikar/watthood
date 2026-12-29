import express from "express";
import mongoose from "mongoose";
import Charger from "../models/charger.model.js";
import { authenticate, requireVerifiedAccount, requireRoles } from "../middleware/auth.middleware.js";
import { chargerReadLimiter } from "../middleware/chargerRateLimit.middleware.js";
import { parseDiscoveryQuery, buildDiscoveryPipeline, validateDiscoveryId, buildDiscoveryDetailsPipeline, publicCharger } from "../utils/discovery.js";

const router = express.Router();
router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.get("/nearby", authenticate, requireVerifiedAccount, requireRoles("driver", "pending_host", "verified_host"), chargerReadLimiter, async (req, res, next) => {
  try {
    const options = parseDiscoveryQuery(req.query);
    const chargers = await Charger.aggregate(buildDiscoveryPipeline(options)).option({ maxTimeMS: 5000 });
    res.json({ success: true, data: { chargers: chargers.map(row => publicCharger(row, true)).filter(Boolean), bookingEnabled: false } });
  } catch (error) { next(error); }
});
router.get("/chargers/:id", authenticate, requireVerifiedAccount, requireRoles("driver", "pending_host", "verified_host"), chargerReadLimiter, async (req, res, next) => {
  try {
    if (Object.keys(req.query).length) throw Object.assign(new Error("Invalid details query"), { status: 400 });
    const id = new mongoose.Types.ObjectId(validateDiscoveryId(req.params.id));
    const [row] = await Charger.aggregate(buildDiscoveryDetailsPipeline(id)).option({ maxTimeMS: 5000 });
    const charger = publicCharger(row);
    if (!charger) return res.status(404).json({ success: false, message: "Charger not found" });
    res.json({ success: true, data: { charger, bookingEnabled: false } });
  } catch (error) { next(error); }
});
export default router;
