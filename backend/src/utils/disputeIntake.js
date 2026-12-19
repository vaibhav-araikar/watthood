export const reportCategories = Object.freeze(['safety', 'conduct', 'charger_access']);
export const disputeCategories = Object.freeze(['booking', 'meter', 'billing']);
const bookingStates = ['requested', 'confirmed', 'rejected', 'expired', 'cancelled', 'in_progress', 'completed', 'no_show'];

export function intakeError(status) {
  const messages = {
    400: 'Invalid case request', 401: 'Active account required', 404: 'Record unavailable',
    409: 'Case or booking conflict', 503: 'Case intake unavailable'
  };
  return Object.assign(new Error(messages[status]), { status });
}

export function validCaseId(value) {
  const id = value?._bsontype === 'ObjectId' && typeof value.toHexString === 'function' ? value.toHexString() : value;
  return typeof id === 'string' && /^[0-9a-f]{24}$/i.test(id);
}
const same = (a, b) => validCaseId(a) && validCaseId(b) && String(a).toLowerCase() === String(b).toLowerCase();
export function caseKind(category) {
  if (reportCategories.includes(category)) return 'report';
  if (disputeCategories.includes(category)) return 'dispute';
  throw intakeError(400);
}
export function parseIntake(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(body)) ||
      Reflect.ownKeys(body).length !== 3 ||
      !['category', 'requestId', 'description'].every(k => Object.hasOwn(body, k))) throw intakeError(400);
  const { requestId, category, description } = body;
  if (typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId) ||
      typeof description !== 'string' || description.length > 4000 ||
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uD800-\uDFFF\u202A-\u202E\u2066-\u2069]/u.test(description)) {
    throw intakeError(400);
  }
  const text = description.replace(/\r\n?/g, '\n').trim().normalize('NFC');
  if (!/[^\p{White_Space}\p{Cf}]/u.test(text) || Array.from(text).length > 2000) throw intakeError(400);
  return { category, requestId, description: text, kind: caseKind(category) };
}

// Resolve the actor from the booking and owner records, including for prior bookings.
export function participant(actor, booking, host) {
  if (!validCaseId(actor) || !same(booking?.hostId, host?._id) || !validCaseId(booking?.driverId) ||
      !validCaseId(host?.userId) || same(booking.driverId, host.userId)) throw intakeError(404);
  if (same(actor, booking.driverId)) return 'driver';
  if (same(actor, host.userId)) return 'host';
  throw intakeError(404);
}

export function caseLinks(category, booking, session) {
  caseKind(category);
  if (!bookingStates.includes(booking?.status) ||
      !['_id', 'hostId', 'chargerId', 'driverId', 'vehicleId'].every(k => validCaseId(booking[k]))) throw intakeError(409);
  const links = { bookingId: booking._id, hostId: booking.hostId, driverId: booking.driverId,
    chargerId: booking.chargerId, sessionId: null };
  if (!['meter', 'billing'].includes(category)) return links;

  // A disputed meter value need not be verified to ask for help.
  const completed = booking.status === 'completed' && session?.status === 'completed';
  const charging = booking.status === 'in_progress' &&
    ['in_progress', 'awaiting_final_verification'].includes(session?.status);
  if (!(completed || (category === 'meter' && charging)) || !validCaseId(session?._id) ||
      !same(session.bookingId, booking._id) ||
      !['hostId', 'chargerId', 'driverId', 'vehicleId'].every(k => same(booking[k], session[k]))) throw intakeError(409);
  return { ...links, sessionId: session._id };
}

export function caseReceipt(row) {
  return { id: String(row._id), kind: row.kind, category: row.category,
    status: 'opened', createdAt: row.createdAt.toISOString() };
}
