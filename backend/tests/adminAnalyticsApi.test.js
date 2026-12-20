import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyticsSurface, analyticsPaths, analyticsView, analyticsFailure, requestStatus
} from '../src/utils/adminAnalyticsApi.js';
import { sources, buildOperationsSnapshot } from '../src/utils/adminAnalytics.js';
import { financialSources, buildFinancialSnapshot } from '../src/utils/financialAnalytics.js';

const switches = { NODE_ENV: 'test', ADMIN_ANALYTICS_API_TEST_ENABLED: 'true',
  ADMIN_ANALYTICS_TEST_ENABLED: 'true', ADMIN_FINANCE_TEST_ENABLED: 'true' };
const opsDb = 'wh_test_analytics_' + 'a'.repeat(20);
const payDb = 'wh_test_pay_' + 'b'.repeat(20);
const request = () => ({
  method: 'GET', originalUrl: analyticsPaths.operations,
  socket: { localAddress: '127.0.0.1', remoteAddress: '127.0.0.1', localPort: 5188 },
  headers: { host: '127.0.0.1:5188', 'x-watthood-analytics': '1' },
  headersDistinct: { host: ['127.0.0.1:5188'], authorization: ['Bearer test'] }
});
const status = req => requestStatus(req, 'operations');
const at = new Date('2026-12-31T18:30:00.000Z');
const empty = fields => Object.fromEntries(Object.keys(fields).map(k => [k, []]));
const operations = () => buildOperationsSnapshot(empty(sources), at);
const finance = () => buildFinancialSnapshot(empty(financialSources), 'test_12345678', at);

test('HTTP activation requires test mode and the exact database namespace', () => {
  assert.equal(analyticsSurface(switches, opsDb), 'operations');
  assert.equal(analyticsSurface(switches, payDb), 'finance');
  for (const name of [undefined, 'watthood_dev', opsDb + 'a', payDb.toUpperCase(), 'wh_test_pay_1234']) {
    assert.equal(analyticsSurface(switches, name), null);
  }
  for (const mode of ['development','production',undefined]) {
    assert.equal(analyticsSurface({ ...switches, NODE_ENV: mode }, payDb), null);
  }
});
test('Neither service switch substitutes for the API switch or its peer', () => {
  for (const [db, flag] of [[opsDb,'ADMIN_ANALYTICS_TEST_ENABLED'], [payDb,'ADMIN_FINANCE_TEST_ENABLED']]) {
    for (const value of [undefined, 'false', true, '1']) {
      assert.equal(analyticsSurface({ ...switches, [flag]: value }, db), null);
      assert.equal(analyticsSurface({ ...switches, ADMIN_ANALYTICS_API_TEST_ENABLED: value }, db), null);
    }
  }
});
test('Local reads accept same-origin GET with or without browser Origin', () => {
  const req = request();
  assert.equal(status(req), 200);
  req.headers.origin = 'http://127.0.0.1:5188';
  req.headers['sec-fetch-site'] = 'same-origin';
  assert.equal(status(req), 200);
  req.headers.origin = 'http://127.0.0.1:5189';
  assert.equal(status(req), 403);
});
test('Require both loopback addresses, a valid port and exact host', () => {
  for (const diff of [{ localAddress: '0.0.0.0' }, { remoteAddress: '::1' }, { localPort: 0 }, { localPort: 65536 }]) {
    const req = request();
    Object.assign(req.socket, diff);
    assert.equal(status(req), 403);
  }
  const req = request();
  req.headers.host = 'localhost:5188';
  assert.equal(status(req), 403);
});
test('Deny unmarked, forwarded and cross-site requests', () => {
  for (const extra of [{ 'x-watthood-analytics': undefined }, { forwarded: 'for=127.0.0.1' },
    { 'x-forwarded-host': 'localhost' }, { 'sec-fetch-site': 'same-site' }, { origin: 'null' }]) {
    const req = request();
    Object.assign(req.headers, extra);
    assert.equal(status(req), 403);
  }
});
test('Require one exact GET path with no implicit HEAD or other report', () => {
  for (const method of ['HEAD','OPTIONS','PUT','POST','DELETE']) assert.equal(status({ ...request(), method }), 404);
  for (const originalUrl of [analyticsPaths.operations + '/', analyticsPaths.operations.toUpperCase(), analyticsPaths.finance]) {
    assert.equal(status({ ...request(), originalUrl }), 404);
  }
});
test('Reject query parameters, request bodies and duplicate credentials', () => {
  assert.equal(status({ ...request(), originalUrl: analyticsPaths.operations + '?' }), 400);
  for (const extra of [{ 'content-length': '22' }, { 'transfer-encoding': 'chunked' }]) {
    const req = request();
    Object.assign(req.headers, extra);
    assert.equal(status(req), 400);
  }
  for (const key of ['host','authorization']) {
    const req = request();
    req.headersDistinct[key].push('other');
    assert.equal(status(req), 400);
  }
});
test('Operations view discards private fields inside nested counts and daily rows', () => {
  const raw = operations();
  raw.email = raw.users.phone = raw.daily[0].sessionId = raw.bookings.byStatus.extra = 'private';
  const result = analyticsView('operations', raw);
  assert.deepEqual(result, operations());
  assert.equal(result.daily[6].date, '2027-01-01');
  assert.notEqual(result.daily[0], raw.daily[0]);
});
test('Require seven consecutive India dates including the current day', () => {
  for (const edit of [v => v.daily.pop(), v => v.daily.reverse(), v => { v.daily[0].date = '2026-02-30'; },
    v => { v.asOf = 'yesterday'; }, v => { v.timeZone = 'UTC'; }]) {
    const raw = operations();
    edit(raw);
    assert.throws(() => analyticsView('operations', raw));
  }
});
test('Reject negative, incomplete and inconsistent operations totals', () => {
  for (const edit of [v => { v.charging.energyWh = -1; }, v => { delete v.cases.pendingReports; },
    v => { v.bookings.total++; }, v => { v.users.active = '1'; }]) {
    const raw = operations();
    edit(raw);
    assert.throws(() => analyticsView('operations', raw));
  }
});
test('Finance view includes only simulated aggregate counts and INR paise', () => {
  const raw = finance();
  raw.account = raw.paise.hostId = raw.counts.paymentId = 'private';
  assert.deepEqual(analyticsView('finance', raw), finance());
  assert.throws(() => analyticsView('operations', raw));
  assert.throws(() => analyticsView('finance', operations()));
});
test('Invalid currency, mode, rounding and unbalanced sums prevent finance output', () => {
  for (const edit of [v => { v.currency = 'USD'; }, v => { v.mode = 'live'; }, v => { v.paise.due = 0.5; },
    v => { v.paise.hostOutstanding++; }, v => { v.counts.captured++; },
    v => { v.paise.pendingRefunds = Number.MAX_SAFE_INTEGER + 1; }]) {
    const raw = finance();
    edit(raw);
    assert.throws(() => analyticsView('finance', raw));
  }
});
test('Unknown errors return a generic unavailable response without diagnostics', () => {
  for (const input of [new Error('private details'), undefined, '401', 500, 200]) {
    assert.deepEqual(analyticsFailure(input), { status: 503, body: { success: false, message: 'Analytics unavailable' } });
  }
  for (const status of [400,401,403,404,409,429,503]) assert.equal(analyticsFailure(status).status, status);
});
