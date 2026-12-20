export const reports = Object.freeze({
  operations: '/api/v1/admin/analytics/operations',
  finance: '/api/v1/admin/analytics/finance'
});
export const states = Object.freeze(['completed','in_progress','confirmed','requested','cancelled','rejected','expired','no_show']);
const dayMs = 86400000;
const numbers = new Intl.NumberFormat('en-IN');
const stamp = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true
});
const calendar = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const updated = value => stamp.format(new Date(value)) + ' IST';
export const dateLabel = day => calendar.format(new Date(day + 'T00:00:00Z'));

function check(ok) {
  if (!ok) throw new Error('Invalid analytics response');
}
export function integer(n) {
  check(Number.isSafeInteger(n) && n >= 0);
  return numbers.format(n);
}
// Avoid rounding away the last paise or watt-hour on large balances.
export function money(n) {
  integer(n);
  return '₹' + numbers.format(BigInt(n) / 100n) + '.' + String(n % 100).padStart(2, '0');
}
export function energy(n) {
  integer(n);
  const fraction = String(n % 1000).padStart(3, '0').replace(/0+$/, '');
  return numbers.format(BigInt(n) / 1000n) + (fraction ? '.' + fraction : '');
}
function exact(row, fields) {
  check(row && Object.getPrototypeOf(row) === Object.prototype &&
    Object.keys(row).length === fields.length && fields.every(key => Object.hasOwn(row, key)));
}
function metrics(row, keys) {
  const names = keys.split(' ');
  exact(row, names);
  for (const key of names) check(Number.isSafeInteger(row[key]) && row[key] >= 0);
  return row;
}
export function seriesTotal(days, field) {
  const n = days.reduce((sum, day) => sum + day[field], 0);
  check(Number.isSafeInteger(n) && n >= 0);
  return n;
}
function validateOperations(d) {
  exact(d, 'asOf timeZone users hosts chargers bookings charging cases daily'.split(' '));
  check(d.timeZone === 'Asia/Kolkata');
  const u = metrics(d.users, 'registered active');
  const h = metrics(d.hosts, 'total approved pending');
  const c = metrics(d.chargers, 'registered approved pending markedAvailable');
  const s = metrics(d.charging, 'active occupied completed energyWh');
  metrics(d.cases, 'pendingDisputes pendingReports resolvedDisputes resolvedReports');
  check(u.active <= u.registered && h.approved + h.pending <= h.total &&
    c.approved + c.pending <= c.registered && c.markedAvailable <= c.approved && s.active <= s.occupied);
  exact(d.bookings, ['total','byStatus']);
  const counts = metrics(d.bookings.byStatus, states.join(' '));
  check(Number.isSafeInteger(d.bookings.total) && d.bookings.total === states.reduce((n,k) => n + counts[k], 0) &&
    counts.completed === s.completed && counts.in_progress === s.occupied);
  check(Array.isArray(d.daily) && d.daily.length === 7);
  const today = Date.parse(d.asOf) + 330 * 60000;
  for (const [i, row] of d.daily.entries()) {
    const { date, ...values } = row;
    check(date === new Date(today - (6 - i) * dayMs).toISOString().slice(0,10));
    metrics(values, 'bookingsCreated sessionsEndedAndCompleted energyWh');
  }
  check(seriesTotal(d.daily, 'bookingsCreated') <= d.bookings.total &&
    seriesTotal(d.daily, 'sessionsEndedAndCompleted') <= s.completed && seriesTotal(d.daily, 'energyWh') <= s.energyWh);
}
function validateFinance(d) {
  exact(d, ['asOf','mode','currency','counts','paise']);
  check(d.mode === 'test' && d.currency === 'INR');
  const c = metrics(d.counts, 'invoices zeroBalance unpaid captured fullyRefunded held pendingRefunds pendingPayouts failedRefunds failedPayouts');
  const p = metrics(d.paise, 'billed due grossCaptured refunded netCollected hostEarnings hostPaid hostOutstanding ' +
    'hostOnHold hostReserved hostUnreserved platformFees feeTax pendingRefunds pendingPayouts clearingBalance');
  check(c.invoices === c.zeroBalance + c.unpaid + c.captured && c.fullyRefunded <= c.captured && c.held <= c.captured &&
    c.pendingRefunds + c.pendingPayouts <= c.captured &&
    p.billed === p.grossCaptured + p.due && p.grossCaptured === p.netCollected + p.refunded &&
    p.netCollected === p.hostEarnings + p.platformFees + p.feeTax &&
    p.netCollected === p.hostPaid + p.clearingBalance && p.hostEarnings === p.hostPaid + p.hostOutstanding &&
    p.hostOutstanding === p.hostOnHold + p.hostReserved + p.hostUnreserved);
}
export function parseReport(surface, body) {
  exact(body, ['success','data']);
  const d = body.data;
  check(body.success === true && Object.hasOwn(reports, surface) && typeof d?.asOf === 'string' &&
    Number.isFinite(Date.parse(d.asOf)) && new Date(d.asOf).toISOString() === d.asOf);
  if (surface === 'operations') validateOperations(d);
  else validateFinance(d);
  return d;
}
export function safeMessage(status) {
  switch (status) {
    case 401: return 'Your preview session expired. Reopen the link from PowerShell.';
    case 403: return 'This session does not have access to this report.';
    case 409: return 'The source records could not be reconciled. Totals are hidden.';
    case 429: return 'Too many requests. Wait a minute before refreshing.';
    default: return 'This report is unavailable. Check the preview server and try again.';
  }
}
export async function loadReport(surface, key, signal, send = fetch) {
  if (!Object.hasOwn(reports, surface) || !/^[a-f0-9]{64}$/.test(key)) throw safeMessage(401);
  const res = await send(reports[surface], { signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
    headers: { 'X-WattHood-Analytics': '1', Authorization: 'Bearer ' + key } });
  if (res.status !== 200) throw safeMessage(res.status);
  check(/^application\/json\b/i.test(res.headers.get('content-type') ?? ''));
  return parseReport(surface, await res.json());
}
