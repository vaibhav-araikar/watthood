// Must run inside a MongoDB transaction. Write the charger FIRST so that
// reservation creation and acceptance serialize against the availability update.
// A thrown conflict aborts the transaction, restoring availability and flags.
export async function protectAvailabilityUpdate({ update, hasReservations, conflict, reservationConflict }) {
  const updated = await update();
  if (!updated) throw conflict();
  if (await hasReservations()) throw reservationConflict();
  return updated;
}
