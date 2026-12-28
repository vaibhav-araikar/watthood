import {reconcileCancelledCharging} from './chargingRecovery.service.js';
import { enqueueBookingNotification } from './bookingNotification.service.js';
import {bookingVoice} from '../utils/bookingVoice.js';
import Booking from '../models/booking.model.js';
import BookingSlot from '../models/bookingSlot.model.js';
import { bookingError } from '../utils/bookingReservation.js';
import { BookingSafetyConflict, SAFETY_CANCELLATION_LIMIT, validateSafetyBatch, validateHeldSlots } from '../utils/bookingSafety.js';

// Caller must first write the corresponding User or Charger in the SAME transaction.
// This serializes against reservation creation and lifecycle acceptance.
// Never interrupt in-progress charging; existing admin occupied protection remains in force.
export async function cancelBookingsForSuspension({driverId, hostId, chargerId, adminId, session}) {
  if (!session?.inTransaction() || !adminId) throw bookingError(500, 'Suspension transaction required');
  const scope = [driverId && {driverId}, hostId && {hostId}, chargerId && {chargerId}].filter(Boolean);
  if (!scope.length) throw bookingError(500, 'Suspension scope required');
  const bookings = await Booking.find({$or:scope,status:{$in:['requested','confirmed','in_progress']}})
    .limit(SAFETY_CANCELLATION_LIMIT+1).session(session).lean();
  validateSafetyBatch(bookings);
  for (const booking of bookings) {
    const held = await BookingSlot.find({bookingId:booking._id}).session(session).lean();
    const count = validateHeldSlots(booking,held);
    const updated = await Booking.updateOne({_id:booking._id,status:booking.status,revision:booking.revision},
      {$set:{status:'cancelled',safetyCancelledBy:adminId},$inc:{revision:1}}, {session,runValidators:true});
    if (updated.modifiedCount!==1) throw new BookingSafetyConflict('Booking changed during suspension');
    // Suspension may end a test call even if this transaction later rolls back.
    bookingVoice.close(String(booking._id));
    await reconcileCancelledCharging(booking,session);
    const deleted = await BookingSlot.deleteMany({bookingId:booking._id},{session});
    if (deleted.deletedCount!==count) throw new BookingSafetyConflict('Slot release conflict');
    await enqueueBookingNotification(booking, 'cancelled', booking.revision+1, session);
  }
  return bookings.length;
}
