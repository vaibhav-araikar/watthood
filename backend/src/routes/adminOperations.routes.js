import express from 'express';
import rateLimit from 'express-rate-limit';
import { adminEnabled, authenticateAdmin, requireAdminPermission } from '../middleware/adminAuth.middleware.js';
import { directories, parseDirectoryQuery } from '../utils/adminDirectory.js';
import { getAdminOverview, listAdminDirectory } from '../services/adminOperations.service.js';

const router = express.Router();
const ipLimiter = rateLimit({ windowMs: 60000, limit: 240, standardHeaders: true, legacyHeaders: false });
const adminLimiter = rateLimit({ windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false, keyGenerator: req => req.adminAuth.admin.id });
router.use((req,res,next) => {
  res.set('Cache-Control','no-store');
  if (!adminEnabled()) return res.status(404).json({success:false,message:'Not found'});
  next();
}, ipLimiter, authenticateAdmin, requireAdminPermission('admin:access'), adminLimiter);
router.get('/overview', requireAdminPermission('analytics:read'), async (req,res,next) => {
  try { res.json({success:true,data:await getAdminOverview()}); } catch (error) { next(error); }
});
for (const [kind,config] of Object.entries(directories)) {
  router.get(`/${kind}`, requireAdminPermission(config.permission), async (req,res,next) => {
    try {
      const options = parseDirectoryQuery(kind,req.query);
      if (!options) return res.status(400).json({success:false,message:'Invalid search or pagination filters'});
      res.json({success:true,data:await listAdminDirectory(kind,options)});
    } catch (error) { next(error); }
  });
}
export default router;
