import { bookingError } from './bookingReservation.js';
import { validDate, validReadingWh } from './chargingSession.js';
import { calculateProgress } from './chargingProgress.js';
import { validateFinalValue } from './chargingFinalMeter.js';

const same = (a,b) => a != null && b != null && String(a) === String(b);
function check(value) {
  if (!value) throw bookingError(409, 'Meter summary requires review');
}

// Participant-only read model. Completion still locks and rechecks the evidence.
export function stoppedMeter(session, booking, ownerId, readings, now) {
  if (!['awaiting_final_verification','completed'].includes(session?.status)) return null;
  const completed = session.status === 'completed';
  check(booking.status === (completed ? 'completed' : 'in_progress') &&
    same(session.bookingId, booking._id) && same(session.driverId, booking.driverId) &&
    same(session.hostId, booking.hostId) && same(session.chargerId, booking.chargerId) &&
    session.pricePerKWhPaise === booking.pricePerKWhPaise && session.powerKW === booking.powerKW &&
    ownerId && !same(ownerId, session.driverId) && validDate(now) &&
    [session.checkedInAt, session.startedAt, session.endedAt].every(validDate) &&
    session.checkedInAt <= session.startedAt && session.startedAt <= session.endedAt && session.endedAt <= now);

  const verified = readings.filter(r => r.verificationStatus === 'verified');
  for (const r of verified) {
    check(same(r.sessionId, session._id) && same(r.chargerId, session.chargerId) &&
      same(r.submittedBy, ownerId) && same(r.verifiedBy, session.driverId) &&
      validReadingWh(r.readingWh) && r.source === 'manual' && validDate(r.recordedAt) &&
      validDate(r.verifiedAt) && r.recordedAt <= r.verifiedAt && r.verifiedAt <= now);
  }
  const first = verified.filter(r => r.readingType === 'initial');
  const last = verified.filter(r => r.readingType === 'final');
  const initial = first[0], final = last[0];
  check(first.length === 1 && same(initial._id, session.initialReadingId) &&
    initial.recordedAt >= session.checkedInAt && initial.verifiedAt <= session.startedAt);
  let latest = initial;
  for (const r of verified.filter(item => item.readingType === 'intermediate')) {
    check(r.recordedAt >= session.startedAt && r.verifiedAt <= session.endedAt && r.readingWh >= initial.readingWh);
    if (r.readingWh > latest.readingWh || (r.readingWh === latest.readingWh && r.recordedAt > latest.recordedAt)) latest = r;
  }
  const values = { initialWh: initial.readingWh, latestWh: latest.readingWh, finalWh: null };
  if (!completed && session.finalReadingId == null && !last.length) return values;
  check(last.length === 1 && same(final._id, session.finalReadingId) &&
    !same(initial._id, final._id) && final.recordedAt >= session.endedAt);
  validateFinalValue(session, initial, latest, final.readingWh, now);
  const result = calculateProgress(initial.readingWh, final.readingWh,
    session.startedAt, session.endedAt, session.pricePerKWhPaise);
  if (completed) {
    check(session.energyConsumedWh === result.energyWh &&
      session.electricityCostPaise === result.electricityCostPaise);
  }
  return { ...values, finalWh: final.readingWh };
}
