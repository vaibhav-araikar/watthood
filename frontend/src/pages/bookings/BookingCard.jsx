import { Link } from 'react-router';
import { ArrowUpRight, CalendarDays, ChevronRight, PlugZap, ReceiptText } from 'lucide-react';
import { BOOKING_STATUSES, bookingDate } from '../../utils/bookingHistory.js';
import { CONNECTORS } from '../../utils/charger.js';
import { rupees } from '../../utils/driverBooking.js';

export default function BookingCard({ row, suffix, detail=false, disabled=false }) {
  const path = '/bookings/' + row.id;
  const complete = row.status === 'completed';
  const session = complete || ['confirmed','in_progress'].includes(row.status);
  const visit = row.status === 'in_progress' ? 'Resume session' : 'Open charging session';
  const Icon = complete ? ReceiptText : ArrowUpRight;
  return <article className="wh-history-card wh-trip-card">
    <header className="wh-trip-head">
      <span className="wh-trip-symbol"><PlugZap size={22} aria-hidden /></span>
      <div>
        <h2>{CONNECTORS[row.connector] || 'EV charger'}{row.powerKW !== null && ' · ' + row.powerKW + ' kW'}</h2>
        <p>{row.chargerRef ? 'Charger ' + row.chargerRef : 'Charging reservation'}</p>
      </div>
      <strong className={'wh-history-status wh-history-' + row.status}>{BOOKING_STATUSES[row.status]}</strong>
    </header>
    <div className="wh-trip-time">
      <CalendarDays size={19} aria-hidden />
      <div><time dateTime={row.startsAt}>{bookingDate(row.startsAt)}</time>
        <span>Until <time dateTime={row.endsAt}>{bookingDate(row.endsAt)}</time> IST</span>
      </div>
    </div>
    <div className="wh-trip-facts">
      <span>#{row.id.slice(-8).toUpperCase()}</span>
      <strong>{row.pricePerKWhPaise ? rupees(row.pricePerKWhPaise) + '/kWh' : 'Rate unavailable'}</strong>
    </div>
    {detail && <>
      {row.status === 'requested' && <p>Host response due by {bookingDate(row.responseDeadline)} IST.</p>}
      <details><summary>Full booking reference</summary><p>{row.id}</p></details>
    </>}
    {!disabled && (!detail || session) && <div className="wh-trip-links">
      {session && <Link className="wh-trip-session" to={path + '/charging' + suffix}>
        <Icon size={17} aria-hidden />{complete ? 'View session receipt' : visit}
      </Link>}
      {!detail && <Link className="wh-trip-open" to={path + suffix}
        aria-label={'View booking details for ' + bookingDate(row.startsAt) + ' IST, ending in ' + row.id.slice(-8)}>
        View details<ChevronRight size={17} aria-hidden />
      </Link>}
    </div>}
  </article>;
}
