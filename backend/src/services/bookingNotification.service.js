import NotificationOutbox from '../models/notificationOutbox.model.js';
import { bookingNotificationEvent } from '../utils/bookingNotification.js';

// Insert in the caller's transaction. A failed insert must roll back the booking change.
export async function enqueueBookingNotification(booking, status, revision, session) {
  if (!session?.inTransaction()) throw new Error('Booking notification transaction required');
  const event = bookingNotificationEvent(booking, status, revision);
  await NotificationOutbox.create([event], {session});
}
