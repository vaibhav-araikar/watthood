import User from '../models/user.model.js';
import Host from '../models/host.model.js';
import Charger from '../models/charger.model.js';
import AdminAuditLog from '../models/adminAuditLog.model.js';
import { directories } from '../utils/adminDirectory.js';

const models = { users: User, hosts: Host, chargers: Charger, audit: AdminAuditLog };

// Counts are live database values, not a cached or simulated dashboard.
export async function getAdminOverview() {
  const jobs = {
    users: User.countDocuments({}),
    activeUsers: User.countDocuments({ accountStatus: 'active' }),
    verifiedEmails: User.countDocuments({ emailVerifiedAt: { $ne: null } }),
    suspendedUsers: User.countDocuments({ accountStatus: 'suspended' }),
    hosts: Host.countDocuments({}),
    activatedHosts: Host.countDocuments({ status: 'approved' }),
    pendingHosts: Host.countDocuments({ status: 'pending_review' }),
    chargers: Charger.countDocuments({ archivedAt: null }),
    pendingChargers: Charger.countDocuments({ archivedAt: null, status: 'pending_review' }),
    approvedChargers: Charger.countDocuments({ archivedAt: null, status: 'approved' }),
  };
  const entries = await Promise.all(Object.entries(jobs).map(async ([key,query]) => [key,await query.maxTimeMS(5000)]));
  return { ...Object.fromEntries(entries), asOf: new Date().toISOString() };
}

// Explicit allowlist projections ensure credentials, precise addresses and evidence never appear here.
export async function listAdminDirectory(kind, { filter, page, limit }) {
  const model = models[kind];
  const [rows, total] = await Promise.all([
    model.find(filter).select(directories[kind].projection).sort({ createdAt: -1, _id: -1 }).skip((page-1)*limit).limit(limit).maxTimeMS(5000).lean(),
    model.countDocuments(filter).maxTimeMS(5000),
  ]);
  return { rows, total, page, limit, pages: Math.ceil(total/limit) };
}
