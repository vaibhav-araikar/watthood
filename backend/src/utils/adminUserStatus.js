// Accept only explicit status transitions and a bounded, printable audit reason.
export function parseUserStatusChange(id, body) {
  if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return null;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 3 || !Object.hasOwn(body,'status') || !Object.hasOwn(body,'reason') || !Object.hasOwn(body,'expectedUpdatedAt')) return null;
  const {status,reason,expectedUpdatedAt} = body;
  if (!['active','suspended'].includes(status) || typeof reason !== 'string' || reason.trim().length < 10 || reason.trim().length > 300 || /[\u0000-\u001f\u007f-\u009f]/.test(reason)) return null;
  if (typeof expectedUpdatedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(expectedUpdatedAt)) return null;
  const revision = new Date(expectedUpdatedAt);
  if (!Number.isFinite(revision.getTime()) || revision.toISOString() !== expectedUpdatedAt) return null;
  return { id, status, reason:reason.trim(), expectedUpdatedAt:revision };
}

// Host suspension must be coordinated with charger and booking lifecycle rules.
// Until that integration exists, only ordinary driver accounts without a host record may be changed.
export function canChangeUserStatus(user, hasHost, nextStatus) {
  return Boolean(user && user.role === 'driver' && !hasHost && ['active','suspended'].includes(user.accountStatus) && ['active','suspended'].includes(nextStatus) && user.accountStatus !== nextStatus);
}
