import { validInterval, canTransition } from './booking.js';
import { validDate } from './chargingSession.js';
import { PRESTART_STATES } from './chargingRecovery.js';
import { validateHeldSlots } from './bookingSafety.js';

export const scanKey = Object.freeze({ status:1, endsAt:1, _id:1 });
export const reason = 'window_ended_without_start';
const id = value => value?._bsontype === 'ObjectId' && /^[a-f0-9]{24}$/.test(String(value));
const same = (a,b) => id(a) && id(b) && String(a) === String(b);
const revision = value => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;
const links = ['chargerId','hostId','driverId','vehicleId'];

export function scanOptions(options = {}) {
  if (!options || Object.getPrototypeOf(options) !== Object.prototype ||
      Object.keys(options).some(k => !['limit','after'].includes(k))) throw new TypeError('Invalid scan');
  const { limit = 20, after = null } = options;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new RangeError('Invalid batch size');
  if (after !== null && (!after || Object.getPrototypeOf(after) !== Object.prototype ||
      Object.keys(after).length !== 2 || !validDate(after.endsAt) || !id(after._id))) {
    throw new TypeError('Invalid continuation');
  }
  return { limit, after };
}

// An elapsed reservation cannot establish whether either participant attended.
export function canReconcile({ booking:b, charger:c, charging:s, held, now }) {
  if (b?.status !== 'confirmed' || !canTransition(b.status,'cancelled') ||
      !validInterval(b.startsAt,b.endsAt) || !validDate(now) || b.endsAt > now ||
      !id(b._id) || !links.every(k => id(b[k])) || !revision(b.revision) || b.revision < 1 ||
      b.safetyCancelledBy != null || !same(c?._id,b.chargerId) || !same(c.hostId,b.hostId) ||
      !['available','offline','maintenance'].includes(c.availabilityStatus) ||
      !Array.isArray(held) || held.some(x => !id(x?._id) || !validDate(x.startsAt) ||
        !same(x.bookingId,b._id) || !same(x.chargerId,b.chargerId))) return false;
  try { validateHeldSlots(b,held); } catch { return false; }
  if (s === null) return true;
  if (!id(s?._id) || !same(s.bookingId,b._id) || !links.every(k => same(s[k],b[k])) ||
      !PRESTART_STATES.includes(s.status) || !revision(s.revision) ||
      ['startedAt','endedAt','finalReadingId','energyConsumedWh','electricityCostPaise','platformFeePaise']
        .some(k => s[k] != null) ||
      ['powerKW','pricePerKWhPaise','currency'].some(k => s[k] !== b[k])) return false;
  if (s.status === 'awaiting_arrival') return s.checkedInAt == null && s.initialReadingId == null;
  if (!validDate(s.checkedInAt) || s.checkedInAt < b.startsAt || s.checkedInAt >= b.endsAt) return false;
  return s.status === 'ready_to_start' ? id(s.initialReadingId) : s.initialReadingId == null;
}
