import { bookingDate } from './bookingHistory.js';

const stages = ['awaiting_arrival','checked_in','awaiting_authorization','ready_to_start',
  'in_progress','awaiting_final_verification','completed'];

// Local to a mounted participant, independent of the server's authorization checks.
// Keep only ordering and binding information, never a photo, token or whole response.
export function sessionSequence() {
  let last, closed = false, authorized = false;
  const reject = () => { throw Error('Session changed or stale'); };
  function read(data) {
    if (data.closed) {
      if (data.booking?.status !== 'requested') closed = true;
      return;
    }
    if (closed) reject();
    const s = data.session;
    if (!s) { if (last) reject(); return; }
    if (authorized && (data.actions?.includes('verify_authorization') ||
        data.actions?.includes('issue_authorization') || data.authorization?.state === 'active')) reject();
    if (last && (s.id !== last.id || s.revision < last.revision ||
        (last.rate !== undefined && (last.rate !== s.pricePerKWhPaise || last.power !== s.powerKW)) ||
        (last.stage === 'disputed' && s.status !== 'disputed') ||
        (s.status === 'disputed' && last.stage === 'completed') ||
        (s.status !== 'disputed' && stages.indexOf(s.status) < stages.indexOf(last.stage)))) reject();
    if (data.authorization?.state === 'consumed') authorized = true;
    last = { id:s.id, revision:s.revision, stage:s.status, rate:s.pricePerKWhPaise, power:s.powerKW };
  }
  function saved(op, result) {
    if (op === 'checkIn') {
      last = { id:result.id,revision:result.revision,stage:'checked_in' };
      return;
    }
    if (op === 'verifyAuthorization') authorized = true;
    const stage = { issue:'awaiting_authorization',start:'in_progress',stop:'awaiting_final_verification',
      complete:'completed' }[op] || last.stage;
    last = { ...last, revision:result.revision, stage };
  }
  return {read,saved};
}

// Times explain the reservation. Only the server may offer check-in or start.
export function slotTimes(booking) {
  const {startsAt,endsAt} = booking || {};
  if (typeof startsAt !== 'string' || typeof endsAt !== 'string' ||
      !(Date.parse(endsAt) > Date.parse(startsAt))) return null;
  return { start:Date.parse(startsAt), end:Date.parse(endsAt),
    label:bookingDate(startsAt) + ' – ' + bookingDate(endsAt) + ' IST' };
}

export function nextStep(data, host, now=Date.now()) {
  if (!data || data.closed) return null;
  const { session:s, actions, pendingReading, authorization, slot } = data;
  const can = action => actions.includes(action);
  if (s?.status === 'completed') return null;
  if (s?.status === 'disputed') return 'A reading is disputed. Wait for a review before continuing.';
  if (pendingReading) return host ? 'Wait for the driver to review the meter photo.' :
    'Compare the reading with the meter photo before confirming.';
  if (!s && can('check_in')) return 'Check in only when you reach the booked charger.';
  if (slot && data.booking.status === 'confirmed' && !actions.length) {
    if (now < slot.start) return 'Check-in opens at the booked start time. Refresh when the slot begins.';
    if (now >= slot.end) return 'The booked time has ended. Refresh to check the latest status.';
  }
  if (!s) return host ? 'The driver checks in first. Refresh after they arrive.' :
    'Check-in is unavailable. Refresh to check the booking.';
  if (can('issue_authorization')) return 'Generate a one-time token when your host is present.';
  if (can('verify_authorization')) return 'Enter the token shown on the booked driver’s screen.';
  if (can('submit_initial')) return 'Record the starting meter and attach its photo.';
  if (can('start')) return 'Check the charger and vehicle before recording the start.';
  if (can('complete')) return 'Check the verified subtotal. Either participant can complete the session.';
  if (can('submit_final')) return 'Record the final meter and attach its photo.';
  if (s.status === 'in_progress') return 'Stop charging at the charger before recording the stop here.';
  if (s.status === 'awaiting_final_verification') return host ?
    'Refresh to check whether a final reading is available.' : 'Wait for the host’s final meter photo.';
  if (s.status === 'ready_to_start' && !host) return 'The host can now start the session.';
  if (authorization?.state === 'blocked') return 'Authorization unavailable. Check the booking with support.';
  if (authorization?.state === 'consumed' && !host) return 'Wait for the host’s starting meter photo.';
  if (authorization?.state === 'active' && !host) return data.secret ?
    'Show the token only to your booked host in person.' : 'Refresh to check authorization with your host.';
  if (host && ['checked_in','awaiting_authorization'].includes(s.status)) return 'Wait for the driver to generate a token.';
  return 'Refresh to check for the next available action.';
}

export function tokenInput(value) {
  // Make it possible to type the displayed groups without changing the API format.
  return String(value).replace(/[ \t\r\n]/g,'').toLowerCase();
}
