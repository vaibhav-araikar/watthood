// Only booking identifiers and status are captured; resolve recipients at delivery time.
const statuses = new Set(['requested', 'confirmed', 'rejected', 'cancelled', 'expired']);
const objectId = value => {
  const id = String(value ?? '');
  if (!/^[a-f0-9]{24}$/i.test(id)) throw new TypeError('Invalid notification reference');
  return id.toLowerCase();
};
export function bookingNotificationEvent(booking, status, revision) {
  if (!statuses.has(status) || !Number.isSafeInteger(revision) || revision < 0 || (status === 'requested') !== (revision === 0)) {
    throw new TypeError('Invalid booking notification transition');
  }
  const bookingId = objectId(booking?._id);
  return {
    _id: `${bookingId}:${revision}`,
    bookingId,
    driverId: objectId(booking.driverId),
    hostId: objectId(booking.hostId),
    revision,
    bookingStatus: status,
    eventType: 'booking.status_changed',
    state: 'pending',
  };
}
