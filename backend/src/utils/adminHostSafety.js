// The host activation record is not a safety approval; account status is separate.
export function canChangeHostStatus(user, host, nextStatus) {
  return Boolean(user && host && ['pending_host','verified_host'].includes(user.role) &&
    ['active','suspended'].includes(user.accountStatus) && ['active','suspended'].includes(nextStatus) &&
    user.accountStatus !== nextStatus);
}
// Never interrupt an occupied charger. Reject inconsistent operational states as well.
export function planHostSafety(chargers, nextStatus) {
  if (!['active','suspended'].includes(nextStatus) || chargers.length > 100) return null;
  if (chargers.some(c => !['offline','available','maintenance'].includes(c.availabilityStatus) ||
    (c.status !== 'approved' && c.availabilityStatus !== 'offline'))) return null;
  // A reactivation must never restore availability or previously approved equipment.
  if (nextStatus === 'active' && chargers.some(c => c.status === 'approved')) return null;
  return chargers.filter(c => c.status === 'approved');
}
export function chargerSafetyFields(reason, adminId, now) {
  return {status:'suspended',availabilityStatus:'offline',locationVerified:false,locationVerifiedAt:null,
    acceptInstantBookings:false,acceptScheduledBookings:false,reviewedAt:now,reviewedBy:adminId,reviewNotes:reason};
}
