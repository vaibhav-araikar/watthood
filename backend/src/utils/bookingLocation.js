// The disclosure window is deliberately narrower than the advance booking window.
export const LOCATION_LEAD_MS = 24 * 60 * 60 * 1000;
const date = value => value instanceof Date && Number.isFinite(+value);
const same = (a,b) => a != null && b != null && String(a) === String(b);
const active = user => user?.accountStatus === 'active' && date(user.emailVerifiedAt);
export function locationAllowed({booking,driver,host,owner,charger,now=new Date()}={}) {
  return Boolean(booking && booking.safetyCancelledBy==null && active(driver) && ['driver','pending_host','verified_host'].includes(driver.role) && same(booking.driverId,driver._id) &&
    ['confirmed','in_progress'].includes(booking.status) && date(now) && date(booking.startsAt) && date(booking.endsAt) && booking.startsAt < booking.endsAt &&
    +now >= +booking.startsAt-LOCATION_LEAD_MS && +now < +booking.endsAt &&
    active(owner) && owner.role==='verified_host' && host?.status==='approved' && same(host.userId,owner._id) && same(booking.hostId,host._id) && !same(owner._id,driver._id) &&
    same(booking.chargerId,charger?._id) && same(charger.hostId,host._id) && charger.status==='approved' && charger.archivedAt===null &&
    ['available','occupied'].includes(charger.availabilityStatus) && charger.locationVerified===true && date(charger.locationVerifiedAt) && date(charger.locationConfirmedAt) && charger.locationVerifiedAt>=charger.locationConfirmedAt && charger.confirmsSafeAccess===true);
}
// Keep contact-like text out of address responses. Check the six-digit
// postal code separately. An unsafe address requires correction by the host.
export function contactFreeAddress(parts) {
  const text=parts.filter(v=>typeof v==='string').join(' ').normalize('NFKC');
  return !/@|https?:|www\.|wa\.me|whatsapp|telegram|\btel\b|\bphone\b|\bmobile\b|\bcall\b/i.test(text) &&
    (text.match(/\p{Nd}/gu)||[]).length<10 && !/\b[a-z0-9-]+\.(com|in|org|net|me|io)\b/i.test(text);
}
export function privateLocation(charger) {
  const a=charger?.address, c=charger?.location?.coordinates;
  if(!a || !['addressLine1','city','state'].every(k=>typeof a[k]==='string'&&a[k].trim()) || typeof a.postalCode!=='string' || !/^[1-9][0-9]{5}$/.test(a.postalCode) || a.country!=='India' || charger.location?.type!=='Point' || !Array.isArray(c) || c.length!==2 || !c.every(Number.isFinite) || Math.abs(c[0])>180 || Math.abs(c[1])>90) return null;
  if(!contactFreeAddress([a.addressLine1,a.addressLine2,a.city,a.state])) return null;
  return {address:{addressLine1:a.addressLine1,addressLine2:typeof a.addressLine2==='string'?a.addressLine2:'',city:a.city,state:a.state,postalCode:a.postalCode,country:a.country},location:{type:'Point',coordinates:[c[0],c[1]]}};
}
