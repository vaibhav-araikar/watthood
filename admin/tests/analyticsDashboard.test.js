import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReport, seriesTotal, states, money, integer, energy, loadReport, safeMessage } from '../src/analytics/analyticsDashboard.js';

function operations() {
  return { success: true, data: {
    asOf: '2026-12-31T18:30:00.000Z', timeZone: 'Asia/Kolkata',
    users: { active: 2, registered: 3 }, hosts: { total: 3, approved: 1, pending: 1 },
    chargers: { registered: 2, approved: 2, pending: 0, markedAvailable: 1 },
    charging: { completed: 7, energyWh: 3500, active: 0, occupied: 0 },
    bookings: { total: 7, byStatus: Object.fromEntries(states.map(k => [k,k === 'completed' ? 7 : 0])) },
    cases: { pendingDisputes: 0, resolvedDisputes: 0, pendingReports: 0, resolvedReports: 0 },
    daily: Array.from({ length: 7 }, (_, i) => ({ date: i === 6 ? '2027-01-01' : '2026-12-' + (26 + i),
      bookingsCreated: 1, sessionsEndedAndCompleted: 1, energyWh: 500 }))
  } };
}
function finance() {
  return { success: true, data: {
    mode: 'test', currency: 'INR', asOf: '2026-12-31T18:30:00.000Z',
    counts: { invoices: 5, zeroBalance: 0, unpaid: 1, captured: 4, fullyRefunded: 0, held: 1,
      pendingRefunds: 0, pendingPayouts: 0, failedRefunds: 0, failedPayouts: 0 },
    paise: { billed: 86436, due: 18816, grossCaptured: 67620, refunded: 4200, netCollected: 63420,
      hostEarnings: 60400, hostPaid: 14400, hostOutstanding: 46000, hostOnHold: 10000, hostReserved: 0,
      hostUnreserved: 36000, platformFees: 3020, feeTax: 0, pendingRefunds: 0, pendingPayouts: 0, clearingBalance: 49020 }
  } };
}
const key = 'a'.repeat(64);
test('Operations and India midnight across a year boundary', () => {
  const view = parseReport('operations', operations());
  assert.equal(view.daily.at(-1).date, '2027-01-01');
  assert.equal(seriesTotal(view.daily, 'energyWh'), 3500);
});
test('Require seven ordered local dates', () => {
  for (const edit of [d => d.daily.pop(), d => d.daily.reverse(), d => { d.timeZone = 'UTC'; },
    d => { d.asOf = '2026-12-31T18:29:59.999Z'; }]) {
    const raw = operations();
    edit(raw.data);
    assert.throws(() => parseReport('operations', raw));
  }
});
test('Reject impossible active or approved counts and inconsistent session links', () => {
  for (const edit of [d => d.users.active += 5, d => d.chargers.approved++, d => d.charging.completed++,
    d => d.bookings.byStatus.confirmed++, d => d.daily[1].energyWh++]) {
    const raw = operations();
    edit(raw.data);
    assert.throws(() => parseReport('operations', raw));
  }
});
test('Reports cannot be substituted or expanded with private fields', () => {
  assert.throws(() => parseReport('finance', operations()));
  assert.throws(() => parseReport('operations', finance()));
  for (const obj of [operations(),finance()]) {
    const kind = obj.data.mode ? 'finance' : 'operations';
    (obj.data.paise ?? obj.data.daily[2]).privateId = 'hidden';
    assert.throws(() => parseReport(kind, obj));
  }
});
test('Five simulated invoices reconcile without counting unpaid invoices', () => {
  assert.equal(parseReport('finance', finance()).paise.netCollected, 63420);
});
test('Reject inconsistent invoice, payout, fee and refund amounts', () => {
  for (const field of ['billed','grossCaptured','refunded','hostOutstanding','hostPaid','platformFees','hostOnHold','clearingBalance']) {
    const raw = finance();
    raw.data.paise[field]++;
    assert.throws(() => parseReport('finance', raw));
  }
});
test('Permit a fully empty provisioned simulator', () => {
  const raw = finance();
  for (const row of [raw.data.paise,raw.data.counts]) for (const field of Object.keys(row)) row[field] = 0;
  assert.equal(parseReport('finance', raw).paise.netCollected, 0);
});
test('Block live balances, invalid currency and impossible held counts', () => {
  for (const edit of [d => { d.mode = 'live'; }, d => { d.currency = 'USD'; }, d => { d.counts.held = 5; }]) {
    const raw = finance();
    edit(raw.data);
    assert.throws(() => parseReport('finance', raw));
  }
});
test('INR keeps the final paise including at the safe integer limit', () => {
  assert.equal(money(1),'₹0.01');
  assert.equal(money(12345678),'₹1,23,456.78');
  assert.equal(money(Number.MAX_SAFE_INTEGER),'₹9,00,71,99,25,47,409.91');
});
test('Format watt-hours as exact kWh', () => {
  assert.equal(energy(1),'0.001');
  assert.equal(energy(3500),'3.5');
  assert.equal(energy(12000),'12');
});
test('Missing values, overflow and negative amounts never become zero', () => {
  for (const bad of [-1,undefined,NaN,0.01,Number.MAX_SAFE_INTEGER + 1,null,'100']) {
    for (const format of [money,integer,energy]) assert.throws(() => format(bad));
  }
});
test('Read only fixed endpoints without cookies, redirects or caching', async () => {
  const signal = new AbortController().signal;
  const view = await loadReport('operations', key, signal, async (path,options) => {
    assert.equal(path, '/api/v1/admin/analytics/operations');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    assert.equal(options.signal, signal);
    assert.equal(options.headers.Authorization, 'Bearer ' + key);
    return Response.json(operations());
  });
  assert.equal(view.bookings.total, 7);
});
test('Missing preview capability and unexpected route prevent network requests', async () => {
  let calls = 0;
  for (const [kind,token] of [['finance',''],['constructor',key],['https://example.test',key]]) {
    await assert.rejects(loadReport(kind, token, undefined, () => calls++));
  }
  assert.equal(calls, 0);
});
test('Server failure details stay out of error messages', async () => {
  for (const status of [401,403,409,429,503]) {
    await assert.rejects(loadReport('finance',key,undefined,async () => new Response('private',{ status })),
      reason => reason === safeMessage(status) && !reason.includes('private'));
  }
});
