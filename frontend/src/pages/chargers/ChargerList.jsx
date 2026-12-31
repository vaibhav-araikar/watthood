import { useState } from 'react';
import { BatteryCharging } from 'lucide-react';
import { CONNECTORS, STATUS_LABELS, AVAILABILITY_LABELS, formatChargerPrice } from '../../utils/charger.js';
import { chargerLabel, chargerViews, filterChargers } from '../../utils/hostDesk.js';
import './ChargersPage.css';

export default function ChargerList({ chargers, busy, onOpen }) {
  const [filter, setFilter] = useState('all');
  const shown = filterChargers(chargers, filter);
  return <>
    <div className="wh-ch-stats" aria-label="Filter by review status" role="group">
      {['all', 'approved', 'pending_review'].map(key => (
        <button key={key} className="wh-ch-stat" disabled={busy} aria-pressed={filter === key}
          onClick={() => setFilter(key)} type="button">
          <span>{key === 'all' ? 'Registered' : chargerViews[key]}</span>
          <strong>{filterChargers(chargers, key).length}</strong>
        </button>
      ))}
    </div>
    <div className="wh-ch-filters">
      <span role="status">{shown.length} of {chargers.length} shown</span>
      <select aria-label="Filter chargers" value={filter} disabled={busy} onChange={e => setFilter(e.target.value)}>
        {Object.entries(chargerViews).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </div>
    {chargers.length > 0 && !shown.length && <div className="wh-ch-empty">
      <p>No chargers match this filter.</p>
      <button className="wh-ch-button" type="button" disabled={busy} onClick={() => setFilter('all')}>
        Show all chargers
      </button>
    </div>}
    <div className="wh-ch-cards">
      {shown.map(charger => (
        <article key={charger.id} className="wh-ch-panel">
          <div className="wh-ch-card-heading">
            <div className="wh-ch-card-icon"><BatteryCharging size={25} aria-hidden /></div>
            <div className="wh-ch-card-info">
              <h3>{charger.name}</h3>
              <p>{charger.address.city}, {charger.address.state}</p>
            </div>
            <span className={'wh-ch-status is-' + charger.status}>{STATUS_LABELS[charger.status]}</span>
          </div>
          <details className="wh-ch-ref">
            <summary>{chargerLabel(charger.id)}</summary>
            <p>{charger.id}</p>
          </details>
          <div className="wh-ch-card-metrics">
            <span>{charger.chargingType.toUpperCase()} · {charger.powerKW} kW</span>
            <strong>{formatChargerPrice(charger.pricePerKWhPaise)}</strong>
          </div>
          <p className="wh-ch-hint">{charger.connectorTypes.map(type => CONNECTORS[type] ?? type).join(', ')}</p>
          <div className="wh-ch-card-footer">
            <span className="wh-ch-hint">{charger.status === 'approved'
              ? AVAILABILITY_LABELS[charger.availabilityStatus] : 'Not approved'}</span>
            <button type="button" className="wh-ch-button" disabled={busy} onClick={() => onOpen(charger.id)}>
              {charger.status === 'draft' ? 'Continue setup' : 'View charger'}
            </button>
          </div>
        </article>
      ))}
    </div>
  </>;
}
