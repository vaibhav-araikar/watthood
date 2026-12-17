import { eligibleForSessionStart, SESSION_STATUS, validDate } from './chargingSession.js';
import { bookingError } from './bookingReservation.js';
const id = value => typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value);
export function parseCheckIn(bookingId, body) {
  if (!id(bookingId) || !body || Object.keys(body).length !== 1 || !Object.hasOwn(body, 'revision') || !Number.isSafeInteger(body.revision) || body.revision < 0) throw bookingError(400, 'Invalid check-in request');
  return { bookingId: bookingId.toLowerCase(), revision: body.revision };
}
export function planCheckIn(context, input, actorId, existing = null) {
  const { booking, now } = context;
  if (!booking || !id(actorId) || String(booking.driverId) !== actorId || String(booking._id) !== input.bookingId) throw bookingError(404, 'Booking not found');
  if (booking.revision !== input.revision) throw bookingError(409, 'Booking revision changed');
  if (!validDate(now) || !eligibleForSessionStart(context)) throw bookingError(409, 'Booking not eligible for check-in');
  if (existing) {
    if (existing.status !== SESSION_STATUS.CHECKED_IN || ['bookingId','driverId','hostId','chargerId','vehicleId'].some(k => String(existing[k]) !== String(k === 'bookingId' ? booking._id : booking[k]))) throw bookingError(409, 'Existing session requires review');
    return { replayed: true };
  }
  return { replayed: false, document: { bookingId: booking._id, driverId: booking.driverId, hostId: booking.hostId, chargerId: booking.chargerId, vehicleId: booking.vehicleId, status: SESSION_STATUS.CHECKED_IN, checkedInAt: now, pricePerKWhPaise: booking.pricePerKWhPaise, powerKW: booking.powerKW } };
}
