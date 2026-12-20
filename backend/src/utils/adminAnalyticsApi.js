import { BOOKING_STATUS } from '@watthood/shared';
import { analyticsEnabled } from './adminAnalytics.js';
import { financeEnabled } from './financialAnalytics.js';

export const readsPerMinute = 12;
export const analyticsPaths = Object.freeze({
  operations: '/api/v1/admin/analytics/operations',
  finance: '/api/v1/admin/analytics/finance'
});

// Each test database can serve exactly one kind of snapshot.
export function analyticsSurface(env, database) {
  if (env?.ADMIN_ANALYTICS_API_TEST_ENABLED !== 'true') return null;
  if (analyticsEnabled(env, database)) return 'operations';
  if (financeEnabled(env, database)) return 'finance';
  return null;
}

export function requestStatus(req, surface) {
  if (!Object.hasOwn(analyticsPaths, surface) || req.method !== 'GET') return 404;
  const { localAddress, remoteAddress, localPort } = req.socket;
  const headers = req.headers;
  const host = '127.0.0.1:' + localPort;
  if (localAddress !== '127.0.0.1' || remoteAddress !== '127.0.0.1' ||
      !Number.isInteger(localPort) || localPort < 1 || localPort > 65535 ||
      headers.host !== host || headers['x-watthood-analytics'] !== '1' ||
      (headers.origin !== undefined && headers.origin !== 'http://' + host) ||
      (headers['sec-fetch-site'] !== undefined && headers['sec-fetch-site'] !== 'same-origin') ||
      Object.keys(headers).some(name => name === 'forwarded' || name.startsWith('x-forwarded-'))) return 403;
  if (req.originalUrl.includes('?') || headers['transfer-encoding'] !== undefined ||
      (headers['content-length'] !== undefined && headers['content-length'] !== '0')) return 400;
  if (req.originalUrl !== analyticsPaths[surface]) return 404;
  if (req.headersDistinct.host?.length !== 1 || req.headersDistinct.authorization?.length > 1) return 400;
  return 200;
}

const messages = new Map([
  [400, 'Invalid analytics request'], [401, 'Admin authentication required'],
  [403, 'Access denied'], [404, 'Not found'], [409, 'Analytics data could not be reconciled'],
  [429, 'Too many requests'], [503, 'Analytics unavailable']
]);
export function analyticsFailure(status) {
  if (!messages.has(status)) status = 503;
  return { status, body: { success: false, message: messages.get(status) } };
}

function check(condition) {
  if (!condition) throw new Error('Analytics response unavailable');
}
function numbers(row, names) {
  return Object.fromEntries(names.split(' ').map(name => {
    const n = row?.[name];
    check(Number.isSafeInteger(n) && n >= 0);
    return [name, n];
  }));
}

// Construct fresh output at every level. Extra fields in service results stay private.
export function analyticsView(surface, data) {
  const asOf = data?.asOf;
  check(typeof asOf === 'string' && Number.isFinite(Date.parse(asOf)) && new Date(asOf).toISOString() === asOf);
  if (surface === 'finance') {
    check(data.mode === 'test' && data.currency === 'INR');
    const counts = numbers(data.counts,
      'invoices zeroBalance unpaid captured fullyRefunded held pendingRefunds pendingPayouts failedRefunds failedPayouts');
    const paise = numbers(data.paise, 'billed due grossCaptured refunded netCollected hostEarnings hostPaid ' +
      'hostOutstanding hostOnHold hostReserved hostUnreserved platformFees feeTax pendingRefunds pendingPayouts clearingBalance');
    check(counts.invoices === counts.zeroBalance + counts.unpaid + counts.captured &&
      paise.billed === paise.due + paise.grossCaptured &&
      paise.grossCaptured === paise.refunded + paise.netCollected &&
      paise.netCollected === paise.hostEarnings + paise.platformFees + paise.feeTax &&
      paise.netCollected === paise.hostPaid + paise.clearingBalance &&
      paise.hostEarnings === paise.hostOutstanding + paise.hostPaid &&
      paise.hostOutstanding === paise.hostOnHold + paise.hostReserved + paise.hostUnreserved);
    return { asOf, mode: 'test', currency: 'INR', counts, paise };
  }
  check(surface === 'operations' && data.timeZone === 'Asia/Kolkata' &&
    Array.isArray(data.daily) && data.daily.length === 7);
  const today = Date.parse(asOf) + 330 * 60000;
  const daily = Array.from(data.daily, (row, i) => {
    const date = new Date(today - (6 - i) * 86400000).toISOString().slice(0, 10);
    check(row?.date === date);
    return { date, ...numbers(row, 'bookingsCreated sessionsEndedAndCompleted energyWh') };
  });
  const bookings = numbers(data.bookings, 'total');
  bookings.byStatus = numbers(data.bookings.byStatus, Object.values(BOOKING_STATUS).join(' '));
  check(bookings.total === Object.values(bookings.byStatus).reduce((sum, n) => sum + n, 0));
  return {
    asOf, timeZone: 'Asia/Kolkata', daily, bookings,
    users: numbers(data.users, 'registered active'),
    hosts: numbers(data.hosts, 'total approved pending'),
    chargers: numbers(data.chargers, 'registered approved pending markedAvailable'),
    charging: numbers(data.charging, 'active occupied completed energyWh'),
    cases: numbers(data.cases, 'pendingDisputes pendingReports resolvedDisputes resolvedReports')
  };
}
