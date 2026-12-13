import { BOOKING_STATUS as S } from '@watthood/shared';

export const SLOT_MS = 30 * 60 * 1000;
export const MAX_ADVANCE_MS = 7 * 24 * 60 * 60 * 1000;
const transitions = {
  [S.REQUESTED]: [S.CONFIRMED, S.REJECTED, S.EXPIRED, S.CANCELLED],
  [S.CONFIRMED]: [S.CANCELLED, S.IN_PROGRESS, S.NO_SHOW],
  [S.IN_PROGRESS]: [S.COMPLETED],
};
// Lifecycle validation is not authorization; services must enforce actor and timing.
export function canTransition(from, to) {
  return Object.hasOwn(transitions, from) && transitions[from].includes(to);
}
export function validInterval(start, end) {
  const a = start instanceof Date ? start.getTime() : NaN;
  const b = end instanceof Date ? end.getTime() : NaN;
  return Number.isFinite(a) && Number.isFinite(b) && a % SLOT_MS === 0 && b % SLOT_MS === 0 && b-a >= SLOT_MS && b-a <= 16*SLOT_MS;
}
export function bookingSlots(start, end) {
  if (!validInterval(start, end)) throw new Error('Invalid booking interval');
  return Array.from({length: (end-start)/SLOT_MS}, (_, i) => new Date(start.getTime()+i*SLOT_MS));
}
export function validRequestWindow(start, end, now = new Date()) {
  return validInterval(start,end) && now instanceof Date && Number.isFinite(now.getTime()) && start.getTime() >= now.getTime()+15*60000 && end.getTime() <= now.getTime()+MAX_ADVANCE_MS;
}
export function requestDeadline(start, now = new Date()) {
  if (!(start instanceof Date) || !(now instanceof Date) || !Number.isFinite(start-now) || start<=now) throw new Error('Invalid request deadline');
  return new Date(Math.min(start.getTime(), now.getTime()+15*60000));
}
// Existing operating hours use Monday=1 and Asia/Kolkata (UTC+05:30).
export function withinOperatingHours(start, end, config) {
  if (!validInterval(start,end) || config?.timeZone !== 'Asia/Kolkata' || !Array.isArray(config.operatingHours)) return false;
  const mins = s => typeof s === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(s) ? Number(s.slice(0,2))*60+Number(s.slice(3)) : NaN;
  return bookingSlots(start,end).every(slot => {
    const local = new Date(slot.getTime()+330*60000);
    const day = local.getUTCDay() || 7;
    const minute = local.getUTCHours()*60+local.getUTCMinutes();
    // Adjacent operating ranges may jointly cover one booking slot.
    const ranges = config.operatingHours.filter(x => x?.day===day).map(x=>[mins(x.opensAt),mins(x.closesAt)]).filter(([a,b])=>a<b).sort((a,b)=>a[0]-b[0]);
    let covered=minute;
    for (const [a,b] of ranges) if(a<=covered && b>covered) covered=b;
    return covered>=minute+30;
  });
}
const sameId = (a,b) => a != null && b != null && String(a) === String(b);
const validDate = x => x instanceof Date && Number.isFinite(x.getTime());
export function eligibleForScheduledBooking({charger,host,owner,driver}={}) {
  const active = user => user?.accountStatus==='active' && validDate(user.emailVerifiedAt);
  const coords=charger?.location?.coordinates;
  return Boolean(active(driver) && ['driver','pending_host','verified_host'].includes(driver.role) && active(owner) && owner.role==='verified_host' && host?.status==='approved' && sameId(host.userId,owner._id) && !sameId(owner._id,driver._id) && sameId(charger?.hostId,host._id) && charger.status==='approved' && charger.archivedAt===null && charger.availabilityStatus==='available' && charger.acceptScheduledBookings===true && charger.locationVerified===true && validDate(charger.locationVerifiedAt) && validDate(charger.locationConfirmedAt) && charger.confirmsSafeAccess===true && charger.location?.type==='Point' && Array.isArray(coords) && coords.length===2 && coords.every(Number.isFinite) && Math.abs(coords[0])<=180 && Math.abs(coords[1])<=90);
}
export function compatibleVehicle(vehicle, driverId, charger, connector) {
  return Boolean(vehicle && sameId(vehicle.userId,driverId) && vehicle.archivedAt===null && typeof connector==='string' && connector!=='other' && Array.isArray(vehicle.connectorTypes) && Array.isArray(charger?.connectorTypes) && vehicle.connectorTypes.includes(connector) && charger.connectorTypes.includes(connector));
}
