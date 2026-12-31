import { bookingDate } from './bookingHistory.js';
import { energy, rupees, subtotal } from './chargingView.js';

const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const natural = n => Number.isSafeInteger(n) && n >= 0;
const duration = seconds => [Math.floor(seconds/3600), Math.floor(seconds/60)%60, seconds%60]
  .map(v => String(v).padStart(2,'0')).join(':');

// Only consume a checked charging snapshot. The raw API object never enters the download.
export function sessionReceipt(data, bookingId) {
  const { booking, session:s, summary:m } = data || {};
  if (!validId(bookingId) || booking?.id !== bookingId || booking.status !== 'completed' ||
      !validId(s?.id) || s.status !== 'completed' || data.pendingReading || data.closed ||
      m?.final !== true || ![m.initial,m.latest,m.wh,m.cost,m.seconds].every(natural) ||
      m.latest - m.initial !== m.wh || s.energyConsumedWh !== m.wh || s.electricityCostPaise !== m.cost ||
      typeof s.startedAt !== 'string' || typeof s.endedAt !== 'string' ||
      Math.floor((Date.parse(s.endedAt)-Date.parse(s.startedAt))/1000) !== m.seconds) return null;
  try {
    if (subtotal(m.wh,s.pricePerKWhPaise) !== m.cost) return null;
  } catch { return null; }
  const ref = bookingId.slice(-8).toUpperCase();
  const rows = [
    ['Booking', '#' + ref],
    ['Started (IST)',bookingDate(s.startedAt)],
    ['Ended (IST)',bookingDate(s.endedAt)],
    ['Duration (h:m:s)',duration(m.seconds)],
    ['Start meter',energy(m.initial)],
    ['Final meter',energy(m.latest)],
    ['Energy used',energy(m.wh)],
    ['Rate',rupees(s.pricePerKWhPaise) + '/kWh'],
    ['Electricity subtotal',rupees(m.cost)],
  ];
  const note = 'Session record only. Excludes fees. This is neither a payment confirmation nor a tax invoice.';
  const text = ['WattHood | Session receipt','',...rows.map(pair => pair.join('  ')),'',note,''].join('\r\n');
  return { rows, note, text, filename:'WattHood-'+ref+'.txt' };
}
