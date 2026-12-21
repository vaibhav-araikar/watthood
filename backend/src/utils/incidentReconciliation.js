// Existing incident fixtures stay isolated. A joint run requires separate opt-in.
export function caseDatabaseEnabled(name, env) {
  if (typeof name !== 'string' || env?.NODE_ENV !== 'test' || env.DISPUTES_TEST_ENABLED !== 'true') return false;
  if (/^wh_test_disputes_[a-f0-9]{20}$/.test(name)) return true;
  return /^wh_test_reconcile_[a-f0-9]{16}$/.test(name) &&
    env.BOOKING_RECONCILIATION_TEST_ENABLED === 'true' && env.INCIDENT_RECONCILIATION_TEST_ENABLED === 'true';
}

// Both transactions must write the same document. A stale snapshot then causes
// a write conflict and MongoDB's transaction helper retries with a fresh view.
export async function coordinateCaseOpening(booking, lock) {
  if (booking.status !== 'confirmed') return;
  await lock('bookings', { _id: booking._id, status: 'confirmed' }, 409);
}
