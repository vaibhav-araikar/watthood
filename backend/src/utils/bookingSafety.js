import { bookingSlots } from './booking.js';
// Only known reservation conflicts should become an administrator-facing 409.
export class BookingSafetyConflict extends Error {
  constructor(message) { super(message); this.name = 'BookingSafetyConflict'; this.status = 409; }
}

export const SAFETY_CANCELLATION_LIMIT = 100;
export function validateSafetyBatch(bookings) {
  if (bookings.length > SAFETY_CANCELLATION_LIMIT || bookings.some(b => !['requested', 'confirmed'].includes(b.status))) {
    throw new BookingSafetyConflict('Active charging or reservation volume requires operations review');
  }
}
export function validateHeldSlots(booking, held) {
  const expected = bookingSlots(booking.startsAt, booking.endsAt).map(Number).sort((a,b)=>a-b);
  const actual = held.map(s=>Number(s.startsAt)).sort((a,b)=>a-b);
  if (held.length !== expected.length || held.some(s=>String(s.bookingId)!==String(booking._id)||String(s.chargerId)!==String(booking.chargerId)) || expected.some((s,i)=>s!==actual[i])) {
    throw new BookingSafetyConflict('Reservation integrity requires operations review');
  }
  return expected.length;
}
