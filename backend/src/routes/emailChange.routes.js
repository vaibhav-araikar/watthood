import express from "express";
import rateLimit from "express-rate-limit";
import { authenticate, requireVerifiedAccount } from "../middleware/auth.middleware.js";
import { requireTrustedOrigin } from "../middleware/csrf.middleware.js";
import { requireEmailChangeDevelopment, sendEmailChangeCodes, confirmEmailChange } from "../controllers/emailChange.controller.js";

const router = express.Router();
const options = { windowMs: 15 * 60 * 1000, standardHeaders: "draft-8", legacyHeaders: false,
  message: { success: false, message: "Too many email change attempts. Try again later." } };
const ipLimiter = rateLimit({ ...options, limit: 40 });
const accountKey = (req) => req.auth.userId.toString();
const requestLimiter = rateLimit({ ...options, limit: 5, keyGenerator: accountKey });
const verifyLimiter = rateLimit({ ...options, limit: 20, keyGenerator: accountKey });

router.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
router.use(requireTrustedOrigin, requireEmailChangeDevelopment, ipLimiter, authenticate, requireVerifiedAccount);
router.post("/request", requestLimiter, sendEmailChangeCodes);
router.post("/verify", verifyLimiter, confirmEmailChange);
export default router;
