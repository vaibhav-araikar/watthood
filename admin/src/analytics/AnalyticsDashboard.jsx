import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, ArrowDownLeft, BarChart3, CalendarDays, ChartNoAxesCombined, ChevronDown, CircleAlert,
  Clock3, Coins, House, Landmark, LockKeyhole, PlugZap, RefreshCw, ShieldCheck, Table2,
  Users, Wallet, Zap
} from 'lucide-react';
import { updated, dateLabel, integer, money, energy, seriesTotal, loadReport, safeMessage } from './analyticsDashboard.js';
import './AnalyticsDashboard.css';

const colors = ['#38e88a','#79bcff','#ffbd70','#ae9af7'];
function Card({ icon: Icon, label, value, hint, unit }) {
  return <section className="kpi panel">
    <h2><Icon size={18}/>{label}</h2>
    <strong>{value}{unit && <small> {unit}</small>}</strong><p>{hint}</p>
  </section>;
}

function List({ title, icon: Icon, items }) {
  return <section className="panel list"><h2><Icon size={18}/>{title}</h2>
    <dl>{items.map(([name,value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
  </section>;
}

function Ring({ title, label, slices, format = integer, children }) {
  const total = slices.reduce((sum, [,n]) => sum + n, 0);
  let offset = 0;
  return <section className="panel ring"><h2>{title}</h2>
    <div className="wheel">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r="52" fill="none" stroke="#25382e" strokeWidth="11"/>
        {total > 0 && slices.map(([name, value],i) => {
          const length = 100 * value / total;
          const start = offset;
          offset += length;
          const gap = value === total ? 0 : Math.min(length / 4, 0.7);
          return value > 0 && <circle key={name} cx="60" cy="60" r="52" fill="none" pathLength="100"
            stroke={colors[i]} strokeWidth="11" strokeDasharray={String(length - gap) + ' 100'}
            strokeDashoffset={-start} transform="rotate(-90 60 60)"/>;
        })}
      </svg>
      <div><strong>{format(total)}</strong><small>{label}</small></div>
    </div>
    <dl>{slices.map(([name,value],i) => <div key={name}><dt><i/>{name}</dt><dd>{format(value)}</dd></div>)}</dl>
    {children}
  </section>;
}

const series = { bookingsCreated: 'Bookings', sessionsEndedAndCompleted: 'Sessions', energyWh: 'Energy' };
function Trend({ days }) {
  const [metric, choose] = useState('bookingsCreated');
  const [tabular, toggle] = useState(false);
  const [focus, select] = useState(null);
  const kwh = metric === 'energyWh';
  const format = value => kwh ? energy(value) + ' kWh' : integer(value);
  const values = days.map(d => d[metric] / (kwh ? 1000 : 1));
  const step = Math.max(1, Math.ceil(Math.max(...values) / 4));
  const y = i => 100 - 25 * values[i] / step;
  const points = days.map((_, i) => (100 * i) + ',' + y(i)).join(' ');
  return <section className="panel trend">
    <div className="row"><h2>Charging activity</h2>
      <button className="tiny" onClick={() => toggle(!tabular)} aria-label={tabular ? 'Show chart' : 'Show data table'}
        title={tabular ? 'Show chart' : 'Show data table'}>{tabular ? <BarChart3/> : <Table2/>}</button>
    </div>
    <div className="period"><CalendarDays size={14}/>{dateLabel(days[0].date)} – {dateLabel(days[6].date)} · IST</div>
    {tabular ? <table><thead><tr><th>Day</th><th>Bookings</th><th>Sessions</th><th>kWh</th></tr></thead>
      <tbody>{days.map(d => <tr key={d.date}><td>{dateLabel(d.date)}</td><td>{integer(d.bookingsCreated)}</td>
        <td>{integer(d.sessionsEndedAndCompleted)}</td><td>{energy(d.energyWh)}</td></tr>)}</tbody></table> :
      <>
        <div className="row chart-tools">
          <div className="summary"><b>{format(seriesTotal(days, metric))}</b> <span>in 7 days</span></div>
          <div className="segmented">{Object.entries(series).map(([key,name]) =>
            <button key={key} aria-pressed={key === metric} onClick={() => { choose(key); select(null); }}>{name}</button>)}</div>
        </div>
        <div className="chart">
          <div className="scale">{[4,3,2,1,0].map(t => <span key={t}>{integer(t * step)}</span>)}</div>
          <div className="plot" onMouseLeave={() => select(null)}>
            <svg viewBox="0 0 600 100" preserveAspectRatio="none" aria-hidden="true">
              <defs><linearGradient id="area" x2="0" y2="1"><stop stopColor="#38e88a" stopOpacity=".32"/>
                <stop offset="1" stopColor="#38e88a" stopOpacity=".015"/></linearGradient></defs>
              {[0,25,50,75,100].map(t => <line key={t} x1="0" x2="600" y1={t} y2={t} stroke="#35473e"
                strokeDasharray="4 5" vectorEffect="non-scaling-stroke"/>)}
              <polygon points={'0,100 ' + points + ' 600,100'} fill="url(#area)"/>
              <polyline points={points} fill="none" stroke="#38e88a" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
            </svg>
            {days.map((d,i) => <button key={d.date} className="point" style={{ left: (i / 6 * 100) + '%' }}
              aria-label={dateLabel(d.date) + ', ' + series[metric] + ' ' + format(d[metric])}
              onFocus={() => select(i)} onBlur={() => select(null)} onClick={() => select(i)} onMouseEnter={() => select(i)}>
              <span className="dot" style={{ top: y(i) + '%' }}>{focus === i && <em>{dateLabel(d.date)} · {format(d[metric])}</em>}</span>
              <span className="day">{dateLabel(d.date)}</span>
            </button>)}
          </div>
        </div>
      </>}
    <p className="note">Today is partial. Sessions and energy use the end date of completed sessions.</p>
  </section>;
}

function Operations({ data }) {
  const { users, chargers, charging, bookings, hosts, cases } = data;
  const b = bookings.byStatus;
  return <>
    <div className="kpis">
      <Card icon={Users} label="Registered users" value={integer(users.registered)} hint={integer(users.active) + ' active accounts'}/>
      <Card icon={PlugZap} label="Chargers" value={integer(chargers.registered)} hint={integer(chargers.markedAvailable) + ' marked available'}/>
      <Card icon={Activity} label="Completed sessions" value={integer(charging.completed)} hint={integer(charging.active) + ' charging now'}/>
      <Card icon={Zap} label="Energy delivered" value={energy(charging.energyWh)} unit="kWh" hint="Verified meter readings"/>
    </div>
    <div className="middle">
      <Trend days={data.daily}/>
      <Ring title="Booking status" label="Total bookings" slices={[
        ['Completed', b.completed], ['In progress', b.in_progress], ['Requested or confirmed', b.requested + b.confirmed],
        ['Other closed', b.cancelled + b.rejected + b.expired + b.no_show]]}>
        <details><summary>View all statuses <ChevronDown size={14}/></summary>
          <dl>{Object.entries(b).map(([name,n]) => <div key={name}><dt>{name.replaceAll('_',' ')}</dt><dd>{integer(n)}</dd></div>)}</dl>
        </details>
      </Ring>
    </div>
    <div className="lists">
      <List title="Host network" icon={House} items={['Total hosts','Approved','Pending review'].map((name,i) =>
        [name,integer([hosts.total,hosts.approved,hosts.pending][i])])}/>
      <List title="Charging network" icon={PlugZap} items={[['Approved chargers',integer(chargers.approved)],
        ['Pending review',integer(chargers.pending)],['Occupied sessions',integer(charging.occupied)]]}/>
      <List title="Case queue" icon={ShieldCheck} items={[['Pending disputes',integer(cases.pendingDisputes)],
        ['Pending reports',integer(cases.pendingReports)],['Resolved disputes',integer(cases.resolvedDisputes)],
        ['Resolved reports',integer(cases.resolvedReports)]]}/>
    </div>
  </>;
}

function Finance({ data: { counts: c, paise: p } }) {
  const allocation = [['Paid to hosts',p.hostPaid],['Unreserved',p.hostUnreserved],['On hold',p.hostOnHold],['Reserved',p.hostReserved]];
  return <>
    <div className="kpis">
      <Card icon={Wallet} label="Net collections" value={money(p.netCollected)} hint="After confirmed refunds"/>
      <Card icon={Coins} label="Platform fees" value={money(p.platformFees)} hint="Excludes fee tax"/>
      <Card icon={ArrowDownLeft} label="Refunded" value={money(p.refunded)} hint={integer(c.fullyRefunded) + ' fully refunded invoices'}/>
      <Card icon={Clock3} label="Host balance" value={money(p.hostOutstanding)} hint={money(p.hostOnHold) + ' on hold'}/>
    </div>
    <div className="middle">
      <section className="panel allocation"><h2>Host earnings</h2>
        <p>All simulated transactions</p><strong>{money(p.hostEarnings)}</strong>
        <div className="stack" aria-hidden="true">{allocation.map(([label,value]) =>
          <span key={label} style={{ width: (p.hostEarnings ? value / p.hostEarnings * 100 : 0) + '%' }}/>)}</div>
        <dl>{allocation.map(([name,value]) => <div key={name}><dt><i/>{name}</dt><dd>{money(value)}</dd></div>)}</dl>
        <p className="note">Holds take priority over reservations. Unreserved funds still need payout approval.</p>
      </section>
      <Ring title="Net collection split" label="After refunds" format={money} slices={[
        ['Host earnings',p.hostEarnings],['Platform fees',p.platformFees],['Fee tax',p.feeTax]]}/>
    </div>
    <div className="lists">
      <List title="Invoice totals" icon={Landmark} items={[['Billed',money(p.billed)],['Amount due',money(p.due)],
        ['Gross captured',money(p.grossCaptured)],['Clearing balance',money(p.clearingBalance)]]}/>
      <List title="Invoices" icon={Wallet} items={[['Total',integer(c.invoices)],['Captured',integer(c.captured)],
        ['Unpaid',integer(c.unpaid)],['Zero balance',integer(c.zeroBalance)],['On hold',integer(c.held)]]}/>
      <List title="Settlement requests" icon={Clock3} items={[[integer(c.pendingRefunds) + ' pending refunds',money(p.pendingRefunds)],
        [integer(c.pendingPayouts) + ' pending payouts',money(p.pendingPayouts)],['Failed refunds',integer(c.failedRefunds)],['Failed payouts',integer(c.failedPayouts)]]}/>
    </div>
  </>;
}

function Dashboard() {
  const access = useRef(null);
  if (access.current === null) {
    const fragment = location.hash.slice(1);
    history.replaceState(null, '', location.pathname);
    access.current = /^[a-f0-9]{64}$/.test(fragment) ? fragment : '';
  }
  const [surface, setSurface] = useState('operations');
  const [round, setRound] = useState(0);
  const [result, show] = useState(null);
  const [locked, setLocked] = useState(!access.current);
  const active = useRef(null);
  function lock() {
    active.current?.abort();
    access.current = '';
    show(null);
    setLocked(true);
  }
  function change(next) {
    active.current?.abort();
    show(null);
    setSurface(next);
    setRound(previous => previous + 1);
  }
  useEffect(() => {
    if (locked) return;
    const task = new AbortController();
    active.current = task;
    const timeout = setTimeout(() => { task.abort(); show({ error: safeMessage(503) }); }, 45000);
    const expire = setTimeout(lock, 15 * 60000);
    window.addEventListener('pagehide', lock);
    loadReport(surface, access.current, task.signal).then(data => {
      if (!task.signal.aborted) show({ data });
    }).catch(error => {
      if (!task.signal.aborted) show({ error: typeof error === 'string' ? error : safeMessage(503) });
    }).finally(() => clearTimeout(timeout));
    return () => {
      task.abort();
      clearTimeout(timeout);
      clearTimeout(expire);
      window.removeEventListener('pagehide', lock);
    };
  }, [surface, round, locked]);

  return <>
    <header><div className="wrap row">
      <div className="brand"><span><Zap size={22} fill="currentColor"/></span>WattHood <small>Admin</small></div>
      <div className="actions"><span className="badge">Sandbox</span>
        {!locked && <button className="tiny" onClick={lock} title="Lock dashboard" aria-label="Lock dashboard"><LockKeyhole/></button>}</div>
    </div></header>
    <main className="wrap">
      {locked ? <section className="panel message"><LockKeyhole/><h1>Dashboard locked</h1><p>Reopen the private link from PowerShell to view the test reports.</p></section> : <>
        <div className="row heading"><h1>Analytics</h1>
          <div className="actions">
            {result?.data && <small>Updated {updated(result.data.asOf)}</small>}
            <button className="refresh" disabled={!result} onClick={() => change(surface)}><RefreshCw size={15}/>Refresh</button>
          </div>
        </div>
        <nav aria-label="Analytics reports">
          <button aria-pressed={surface === 'operations'} onClick={() => surface !== 'operations' && change('operations')}><ChartNoAxesCombined/>Operations</button>
          <button aria-pressed={surface === 'finance'} onClick={() => surface !== 'finance' && change('finance')}><Landmark/>Finance</button>
        </nav>
        {!result ? <div role="status" className="panel message"><RefreshCw className="spin"/>Loading {surface}…</div> :
          result.error ? <section className="panel message" role="alert"><CircleAlert/><p>{result.error}</p>
            <button className="refresh" onClick={() => change(surface)}>Try again</button></section> :
            surface === 'operations' ? <Operations data={result.data}/> : <Finance data={result.data}/>}
        <footer>Test data only · Operations and finance use separate snapshots.</footer>
      </>}
    </main>
  </>;
}
createRoot(document.getElementById('root')).render(<Dashboard/>);
