import test from 'node:test';
import assert from 'node:assert/strict';
import { money, energy, parseView, totals } from '../src/pages/payments/paymentView.js';

const session = { id: 'WH-10524', station: 'Test fixture', date: '2026-01-01T00:00:00Z',
  wh: 22400, rate: 800, electricity: 17920, fee: 896, tax: 0, refund: 0, state: 'due' };
const view = (role, ...rows) => parseView({ role, rows });
const values = data => totals(data).map(item => item[1]);

test('Format INR and metered energy exactly', () => {
  assert.equal(money(18816), '₹188.16');
  assert.equal(money(1), '₹0.01');
  assert.equal(money(123456789), '₹12,34,567.89');
  assert.equal(energy(2), '0.002 kWh');
  assert.equal(energy(20000), '20 kWh');
  assert.equal(energy(0), '0 kWh');
  assert.equal(energy(22400), '22.4 kWh');
});
test('Reject invalid and unsafe amounts', () => {
  for (const invalid of [null, '2', 0.1, -1, Infinity, 2 ** 53]) {
    assert.throws(() => money(invalid));
    assert.throws(() => view('driver', { ...session, fee: invalid }));
  }
});
test('Reject duplicate invoices, unknown roles and invalid status', () => {
  assert.throws(() => view('driver', session, session));
  assert.throws(() => view('admin', session));
  assert.throws(() => view('host', session));
  assert.throws(() => view('driver', { ...session, state: 'settled' }));
});
test('Require consistent energy, references and dates', () => {
  for (const change of [{ id: 'bad' }, { wh: 0 }, { rate: 0 }, { date: 'unknown' }, { station: null }]) {
    assert.throws(() => view('driver', { ...session, ...change }));
  }
});
test('Driver capture moves the exact amount from due to paid', () => {
  assert.deepEqual(values(view('driver', session)), [18816, 0, 0]);
  assert.deepEqual(values(view('driver', { ...session, state: 'paid' })), [0, 18816, 0]);
});
test('Net paid subtracts refunds once and includes captured funds under review', () => {
  assert.deepEqual(values(view('driver', { ...session, state: 'partial', refund: 4200 },
    { ...session, id: 'WH-10525', state: 'hold' })), [0, 33432, 4200]);
  assert.throws(() => view('driver', { ...session, state: 'partial', refund: 18817 }));
});
test('Host only sees electricity amounts and cannot count unpaid sessions as earnings', () => {
  const data = view('host', { ...session, state: 'pending', privateId: 'hidden' },
    { ...session, id: 'WH-10525', state: 'earned', refund: 4000 });
  assert.deepEqual(values(data), [13920, 0, 0]);
  for (const field of ['tax', 'fee', 'privateId', 'payout']) assert.equal(field in data.rows[0], false);
});
test('Host separates completed payout from hold', () => {
  assert.deepEqual(values(view('host', { ...session, state: 'settled' },
    { ...session, state: 'hold', id: 'WH-10525' })), [0, 17920, 17920]);
});
test('Finance validates host payout and separates it from the collected total', () => {
  assert.deepEqual(values(view('finance', { ...session, state: 'paid', payout: 17920 })), [18816, 17920, 0]);
  assert.throws(() => view('finance', { ...session, payout: 18816 }));
});
test('Empty history reports zero for each audience', () => {
  for (const role of ['driver', 'host', 'finance']) assert.deepEqual(values(view(role)), [0, 0, 0]);
});
