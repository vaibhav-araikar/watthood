export const titles = { driver: 'Payments', host: 'Earnings', finance: 'Payment overview' };
export const states = {
  due: 'Payment due', paid: 'Paid', partial: 'Partial refund', hold: 'On hold',
  pending: 'Awaiting payment', earned: 'To be paid', settled: 'Paid out', refunded: 'Refunded'
};
const valid = ok => { if (!ok) throw new Error('Invalid payment data'); };
const paise = x => Number.isSafeInteger(x) && x >= 0;
const rupees = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
export function money(value) {
  valid(paise(value));
  const amount = BigInt(value);
  return '₹' + rupees.format(amount / 100n) + '.' + String(amount % 100n).padStart(2, '0');
}
export function energy(wh) {
  valid(paise(wh));
  return (wh / 1000).toFixed(3).replace(/\.?0+$/, '') + ' kWh';
}
export function parseView(data) {
  valid(data && Object.hasOwn(titles, data.role) && Array.isArray(data.rows) && data.rows.length <= 50);
  const host = data.role === 'host';
  const seen = new Set();
  const rows = data.rows.map(row => {
    const { id, station, date, wh, rate, electricity, refund, state } = row;
    valid(typeof id === 'string' && /^WH-[0-9]{5}$/.test(id) && !seen.has(id));
    seen.add(id);
    valid(typeof station === 'string' && station.length > 0 && station.length <= 70);
    valid(typeof date === 'string' && Number.isFinite(Date.parse(date)));
    valid([wh, rate, electricity, refund].every(paise) && rate > 0 &&
      (BigInt(wh) * BigInt(rate) + 500n) / 1000n === BigInt(electricity));
    const allowed = host ? ['pending','earned','settled','hold','refunded'] : ['due','paid','partial','hold','refunded'];
    valid(allowed.includes(state));
    const fee = host ? 0 : row.fee;
    const tax = host ? 0 : row.tax;
    const gross = electricity + fee + tax;
    valid(paise(fee) && paise(tax) && paise(gross) && refund <= gross);
    if (state === 'due' || state === 'pending') valid(refund === 0 && gross > 0);
    if (state === 'paid') valid(refund === 0);
    if (state === 'partial') valid(refund > 0 && refund < gross);
    if (state === 'refunded') valid(refund === gross);
    const clean = { id, station, date, wh, rate, electricity, refund, state, net: gross - refund };
    if (!host) Object.assign(clean, { fee, tax });
    if (data.role === 'finance') {
      valid(paise(row.payout) && row.payout <= electricity && (state !== 'due' || !row.payout));
      clean.payout = row.payout;
    }
    return clean;
  });
  const view = { role: data.role, rows };
  totals(view);
  return view;
}
export function totals({ role, rows }) {
  const sum = (include, field = 'net') => rows.reduce((n, row) => {
    const amount = n + (include(row) ? row[field] : 0);
    valid(paise(amount));
    return amount;
  }, 0);
  const received = row => row.state !== 'due';
  if (role === 'host') return [
    ['To be paid', sum(r => r.state === 'earned')],
    ['Paid out', sum(r => r.state === 'settled')],
    ['On hold', sum(r => r.state === 'hold')]
  ];
  if (role === 'finance') return [
    ['Net collected', sum(received)], ['Paid to hosts', sum(received, 'payout')], ['Refunds', sum(received, 'refund')]
  ];
  return [
    ['Amount due', sum(r => !received(r))], ['Net paid', sum(received)], ['Refunds', sum(received, 'refund')]
  ];
}
