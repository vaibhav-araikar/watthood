import { getAdminSession } from '../services/adminAuth.service.js';
import { hasAdminPermission } from '../utils/adminSecurity.js';

// This foundation is intentionally local-development only
export const adminEnabled = () => process.env.NODE_ENV === 'development' && process.env.ADMIN_AUTH_ENABLED === 'true';
export function requireAdminOrigin(req, res, next) {
  if (!process.env.ADMIN_ORIGIN || req.get('Origin') !== process.env.ADMIN_ORIGIN) return res.status(403).json({ success: false, message: 'Untrusted admin origin' });
  next();
}
export async function authenticateAdmin(req, res, next) {
  try {
    const authorization = req.get('Authorization');
    const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
    const result = await getAdminSession(token);
    if (!result) return res.status(401).json({ success: false, message: 'Admin session expired or invalid' });
    req.adminAuth = result;
    next();
  } catch (error) { next(error); }
}
export const requireAdminPermission = permission => (req, res, next) => {
  if (!req.adminAuth) return res.status(401).json({ success: false, message: 'Admin authentication required' });
  if (!hasAdminPermission(req.adminAuth.admin.role, permission)) return res.status(403).json({ success: false, message: 'Admin permission required' });
  next();
};
