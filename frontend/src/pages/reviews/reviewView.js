const valid = value => { if (!value) throw new Error('Invalid review data'); };
const stars = n => Number.isInteger(n) && n >= 1 && n <= 5;
const id = s => typeof s === 'string' && /^[a-f0-9]{24}$/.test(s);
export const reasons = Object.freeze({ abuse: 'Abuse or harassment', privacy: 'Privacy concern', spam: 'Spam', unrelated: 'Unrelated to this session' });
export const labels = ['Choose a rating', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

export function reviewPayload(rating, text) {
  valid(stars(rating) && typeof text === 'string' && text.length <= 1000);
  const comment = text.replace(/\r\n?/g, '\n').trim().normalize('NFC');
  valid([...comment].length <= 500 && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uD800-\uDFFF\u202A-\u202E\u2066-\u2069]/u.test(comment));
  return { rating, comment };
}
export function reportPayload(row, reason) {
  valid(id(row?.id) && Number.isSafeInteger(row.revision) && row.revision > 0);
  valid(typeof reason === 'string' && Object.hasOwn(reasons, reason));
  return { reason, revision: row.revision };
}
export function parseProfile(data) {
  valid(['driver','host'].includes(data?.role) && id(data.sessionId));
  valid(Array.isArray(data.sessions) && data.sessions.length >= 1 && data.sessions.length <= 50);
  const sessions = data.sessions.map(({ station, endedAt, wh, rating, state }, index) => {
    valid(typeof station === 'string' && station.trim() && station.length <= 80 &&
      typeof endedAt === 'string' && Number.isFinite(Date.parse(endedAt)) && Number.isSafeInteger(wh) && wh >= 0);
    valid((index === 0 && rating === null && state === null) ||
      (stars(rating) && ['pending','published'].includes(state)));
    return { station, endedAt, wh, rating, state };
  });
  return { role: data.role, sessionId: data.sessionId, sessions,
    direction: data.role === 'driver' ? 'host_to_driver' : 'driver_to_host' };
}
export function parseRating(data) {
  const { count, average } = data;
  valid(Number.isSafeInteger(count) && count >= 0 && (count === 0 ? average === null :
    Number.isFinite(average) && average >= 1 && average <= 5 && Number.isInteger(average * 10)));
  return { count, average };
}
export function parsePage(data, before = null) {
  valid(Array.isArray(data?.items) && data.items.length <= 20 && (before === null || id(before)));
  let previous = before;
  const items = data.items.map(row => {
    valid(id(row.id) && (!previous || row.id < previous) && stars(row.rating) &&
      Number.isSafeInteger(row.revision) && row.revision > 0);
    previous = row.id;
    return { id: row.id, rating: row.rating, revision: row.revision };
  });
  valid(data.next === null || (items.length === 20 && data.next === previous));
  return { items, next: data.next };
}
export function validReceipt(data) {
  return id(data?.id) && data.status === 'pending' && typeof data.replayed === 'boolean';
}
export function safeError(error) {
  switch (error?.status) {
    case 401: return 'This preview link has expired. Start a new preview and open its complete link.';
    case 403: return 'Access denied. Use the local link for your role.';
    case 400: return 'Check your rating and remove any unsupported characters.';
    case 404: case 409: return 'This review has changed. Refresh to see its current status.';
    case 429: return 'Too many requests. Wait a minute before trying again.';
    default: return 'Could not confirm the latest status. Refresh before trying again.';
  }
}
