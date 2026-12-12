// Bounded, literal search: never pass raw query objects or regex syntax to MongoDB.
export const directories = Object.freeze({
  users: { permission: 'users:read', statusField: 'accountStatus', statuses: ['active','suspended','deletion_pending'], searchFields: ['name','email','phone'], projection: '_id name email phone role accountStatus emailVerifiedAt createdAt lastLoginAt updatedAt', roles: ['driver','pending_host','verified_host'] },
  hosts: { permission: 'hosts:read', statusField: 'status', statuses: ['draft','pending_review','approved','rejected'], searchFields: ['displayName','address.city','address.state'], projection: '_id userId displayName propertyType propertyAuthorization status address.city address.state submittedAt reviewedAt createdAt' },
  chargers: { permission: 'chargers:read', statusField: 'status', statuses: ['draft','pending_review','approved','rejected','suspended'], searchFields: ['name','address.city','address.state'], projection: '_id hostId name chargingType powerKW pricePerKWhPaise status availabilityStatus locationVerified locationVerifiedAt address.city address.state createdAt' },
  audit: { permission: 'audit:read', statusField: 'action', statuses: ['admin.login','admin.logout','user.suspend','user.reactivate','charger.approve','charger.reject','charger.return_to_draft','charger.evidence_view','host.suspend','host.reactivate','charger.suspend','charger.reopen'], searchFields: [], projection: '_id adminId action sessionId createdAt targetId targetType reason previousStatus newStatus verificationMethod verificationReference verificationChecks' },
});
export function parseDirectoryQuery(kind, query = {}) {
  if (!Object.hasOwn(directories,kind)) return null;
  const config = directories[kind];
  if (Object.keys(query).some(key => !['q','status','role','page','limit'].includes(key) || typeof query[key] !== 'string')) return null;
  const { q = '', status = '', role = '', page = '1', limit = '20' } = query;
  if (!/^\d{1,4}$/.test(page) || !/^\d{1,2}$/.test(limit) || +page < 1 || +page > 500 || +limit < 1 || +limit > 50 || q.length > 100 || (status && !config.statuses.includes(status)) || (role && !config.roles?.includes(role)) || (q.trim() && !config.searchFields.length)) return null;
  const filter = kind === 'chargers' ? { archivedAt: null } : {};
  if (status) filter[config.statusField] = status;
  if (role) filter.role = role;
  if (q.trim()) {
    const literal = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = config.searchFields.map(field => ({ [field]: { $regex: literal, $options: 'i' } }));
  }
  return { filter, page: +page, limit: +limit };
}
