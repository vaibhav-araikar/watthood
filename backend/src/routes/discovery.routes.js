import express from "express";
import Charger from "../models/charger.model.js";
import { authenticate, requireVerifiedAccount, requireRoles } from "../middleware/auth.middleware.js";
import { chargerReadLimiter } from "../middleware/chargerRateLimit.middleware.js";
import { parseDiscoveryQuery, buildDiscoveryPipeline } from "../utils/discovery.js";

const router = express.Router();
router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.get("/nearby", authenticate, requireVerifiedAccount, requireRoles("driver", "pending_host", "verified_host"), chargerReadLimiter, async (req, res, next) => {
  try {
    const options = parseDiscoveryQuery(req.query);
    const chargers = await Charger.aggregate(buildDiscoveryPipeline(options)).option({ maxTimeMS: 5000 });
    res.json({ success: true, data: { chargers, bookingEnabled: false } });
  } catch (error) { next(error); }
});
export default router;
