export const topics = Object.freeze({ meter: 'Meter reading', billing: 'Billing', booking: 'Booking',
  charger_access: 'Charger access', conduct: 'Conduct', safety: 'Safety' });
export const states = Object.freeze({ opened: 'Submitted', assigned: 'Assigned', investigating: 'In review',
  resolved: 'Resolved', invited: 'Invitation' });
export const outcomes = Object.freeze({ upheld: 'Upheld', not_upheld: 'Not upheld', inconclusive: 'Inconclusive' });
const valid = condition => { if (!condition) throw new Error('Invalid case data'); };
const id = v => typeof v === 'string' && /^[a-f0-9]{24}$/.test(v);
const known = (values, key) => typeof key === 'string' && Object.hasOwn(values, key);
const revision = n => Number.isSafeInteger(n) && n > 0;
const quota = n => Number.isInteger(n) && n >= 0 && n <= 5;
const date = s => typeof s === 'string' && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
export const sizeLimit = 3 * 1024 * 1024;
export function parseDirectory(data) {
  valid(['driver','host'].includes(data?.role) && Array.isArray(data.bookings) && data.bookings.length > 0 &&
    data.bookings.length <= 50 && Array.isArray(data.cases) && data.cases.length <= 51);
  const bookings = data.bookings.map(({ id: key, station, endedAt }) => {
    valid(id(key) && typeof station === 'string' && station.trim() && station.length <= 80 && date(endedAt));
    return { id: key, station, endedAt };
  });
  valid(new Set(bookings.map(row => row.id)).size === bookings.length);
  const cases = data.cases.map(({ id: key, bookingId, status, category, sent }) => {
    valid(id(key) && bookings.some(b => b.id === bookingId) && known(states, status) && quota(sent));
    if (status === 'invited') return { id: key, bookingId, status, sent };
    valid(known(topics, category));
    return { id: key, bookingId, status, sent, category };
  });
  valid(new Set(cases.map(row => row.id)).size === cases.length);
  return { role: data.role, bookings, cases };
}
export function parseDetail(row, window, state) {
  valid(revision(window?.revision) && quota(window.remaining));
  const base = { revision: window.revision, remaining: window.remaining };
  if (row.status === 'invited') {
    valid(state == null);
    return { ...base, status: 'invited', outcome: null };
  }
  valid(state?.id === row.id && state.revision === base.revision && state.status !== 'invited' &&
    known(states, state.status) && (state.status === 'resolved'
      ? base.remaining === 0 && known(outcomes, state.outcome) : state.outcome === null));
  return { ...base, status: state.status, outcome: state.outcome };
}
export function cleanText(text, max) {
  valid(typeof text === 'string' && text.length <= 2 * max &&
    !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uD800-\uDFFF\u202A-\u202E\u2066-\u2069]/u.test(text));
  const value = text.replace(/\r\n?/g, '\n').trim().normalize('NFC');
  valid(/[^\p{White_Space}\p{Cf}]/u.test(value) && [...value].length <= max);
  return value;
}
export function availableTopics(cases, bookingId) {
  return Object.keys(topics).filter(category => !['meter','billing','booking'].includes(category) ||
    !cases.some(row => row.bookingId === bookingId && row.category === category));
}
export function validateFile(type, size) {
  valid(['image/png','image/jpeg'].includes(type) && Number.isInteger(size) && size >= 12 && size <= sizeLimit);
}
export function photo(data) {
  valid(typeof data?.base64 === 'string' && data.base64.length <= 4194304);
  const bytes = atob(data.base64);
  validateFile(data.contentType, bytes.length);
  valid(btoa(bytes) === data.base64 && (data.contentType === 'image/png'
    ? bytes.startsWith('\x89PNG\r\n\x1a\n') : bytes.startsWith('\xff\xd8') && bytes.endsWith('\xff\xd9')));
  return { contentType: data.contentType, base64: data.base64 };
}
export function checkReceipt(data, category, hasImage) {
  valid(id(data?.id) && date(data.createdAt) && typeof data.replayed === 'boolean');
  if (category) valid(data.category === category && data.status === 'opened' && known(topics, category));
  else valid(typeof data.hasImage === 'boolean' && data.hasImage === hasImage);
  return data.id;
}
export function safeMessage(error) {
  switch (error?.status) {
    case 401: return 'This link has expired. Open a fresh preview link.';
    case 403: return 'Access denied. Check your preview link.';
    case 400: return 'Check the text and try a valid JPEG or PNG.';
    case 404: case 409: return 'This case or invitation has changed, or this entry already exists. Refresh your cases.';
    case 413: case 415: return 'Choose a JPEG or PNG up to 3 MiB.';
    case 429: return 'Too many requests. Wait a minute before trying again.';
    default: return 'Could not confirm the request. Retry without changing your entry.';
  }
}
