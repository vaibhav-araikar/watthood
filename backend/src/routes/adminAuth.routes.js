import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { adminEnabled, requireAdminOrigin, authenticateAdmin, requireAdminPermission } from '../middleware/adminAuth.middleware.js';
import { loginAdmin, logoutAdmin } from '../services/adminAuth.service.js';

const router = express.Router();
const loginSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254), password: z.string().min(1).refine(value => Buffer.byteLength(value, 'utf8') <= 72), otp: z.string().regex(/^\d{6}$/) }).strict();
const rateOptions = { windowMs: 15 * 60 * 1000, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many admin authentication requests. Try again later.' } };
const ipLimiter = rateLimit({ ...rateOptions, limit: 20 });
const accountLimiter = rateLimit({ ...rateOptions, limit: 5, keyGenerator: req => req.adminLogin.email });
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!adminEnabled()) return res.status(404).json({ success: false, message: 'Not found' });
  next();
});
router.post('/login', requireAdminOrigin, ipLimiter, (req, res, next) => {
  const result = loginSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ success: false, message: 'Enter valid administrator credentials and code' });
  req.adminLogin = result.data; next();
}, accountLimiter, async (req, res, next) => {
  try {
    const data = await loginAdmin(req.adminLogin);
    if (!data) return res.status(401).json({ success: false, message: 'Invalid administrator credentials or code' });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});
router.get('/me', authenticateAdmin, requireAdminPermission('admin:access'), (req, res) => res.json({ success: true, data: { admin: req.adminAuth.admin, expiresAt: req.adminAuth.expiresAt } }));
router.post('/logout', requireAdminOrigin, authenticateAdmin, async (req, res, next) => {
  try { await logoutAdmin(req.adminAuth.admin.id, req.adminAuth.sessionId); res.json({ success: true }); } catch (error) { next(error); }
});
export default router;
