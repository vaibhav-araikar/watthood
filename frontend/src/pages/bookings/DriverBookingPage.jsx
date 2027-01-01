import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { ArrowLeft, ArrowRight, Clock3, LockKeyhole, Zap } from "lucide-react";
import { bookingRequest, loadVehicles } from "../../utils/authStore.js";
import { CONNECTORS } from "../../utils/charger.js";
import { bookingError, dayWindow, indiaDate, intervalFromSlots, rupees, timeLabel } from "../../utils/driverBooking.js";
import {
  isId, bookingCharger, choices, days, dateLabel, availableCount, durationLabel, estimate,
  readSlots, requestBody, receipt, statusLabels, submissionOutcome, MIN_LEAD,
} from "../../utils/bookingReview.js";
import { initialChoice, requestedPlug } from "../../utils/vehiclePlugs.js";
import { useSearchSession } from "../../context/SearchSession.jsx";
import useAuth from "../../hooks/useAuth.js";
import "./DriverBookingPage.css";

const single = list => list?.length === 1 ? list[0] : "";
const focus = ref => requestAnimationFrame(() => ref.current?.focus());
export default function DriverBookingPage() {
  const { chargerId } = useParams();
  const { user, sessionGeneration } = useAuth();
  const [reload, setReload] = useState(0);
  return <BookingForm key={JSON.stringify([user?.id,sessionGeneration,chargerId,reload])}
    chargerId={chargerId} reload={() => setReload(n=>n+1)} />;
}

function BookingForm({ chargerId, reload }) {
  const location = useLocation();
  const searchSession = useSearchSession();
  const [requested] = useState(() => requestedPlug(location.state));
  const [charger, setCharger] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [vehicleId, setVehicleId] = useState("");
  const [connector, setConnector] = useState("");
  const [calendar, setCalendar] = useState(days);
  const [day, setDay] = useState(calendar[0]);
  const [available, setAvailable] = useState(null);
  const [start, setStart] = useState("");
  const [count, setCount] = useState(1);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [pending, setPending] = useState(null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);
  const query = useRef(null), write = useRef(null), ticket = useRef(null);
  const review = useRef(null), slotPanel = useRef(null), problem = useRef(null);
  const vehicle = vehicles.find(v => v.id === vehicleId);
  const plugs = vehicle?.plugs || [];
  const frozen = Boolean(sending || pending || result);
  const maxCount = availableCount(available?.slots || [], start);
  const interval = start && count <= maxCount ? intervalFromSlots(available.slots,start,count) : null;
  const cost = interval && estimate(charger,count);

  function clear() {
    query.current?.abort();
    query.current = null;
    setChecking(false);
    setAvailable(null);
    setStart("");
    setCount(1);
    setError("");
  }
  useEffect(() => {
    const c = new AbortController();
    async function load() {
      if (!isId(chargerId)) { setError("This charger link is invalid. Choose a charger again."); return; }
      try {
        const [data, rows] = await Promise.all([
          bookingRequest("details",chargerId,c.signal), loadVehicles(c.signal),
        ]);
        if (c.signal.aborted) return;
        const next = bookingCharger(chargerId,data);
        const options = choices(rows, next);
        const startChoice = initialChoice(options, requested);
        setVehicles(options.vehicles);
        setVehicleId(startChoice.id);
        setConnector(startChoice.connector);
        setCharger(next);
      } catch (e) {
        if (!c.signal.aborted) setError(e?.response?.status === 404
          ? "This charger is no longer available." : "Could not load the charger and vehicles. Please retry.");
      }
    }
    load();
    window.scrollTo(0,0);
    return () => { c.abort(); query.current?.abort(); write.current?.abort(); };
  },[chargerId, requested]);

  // A completed or uncertain write must survive visibility changes while this page is mounted.
  useEffect(() => {
    if (frozen || blocked || !charger) return;
    function refresh() {
      if (ticket.current || document.hidden) return;
      const dates = days();
      setCalendar(dates);
      const changedDay = !dates.includes(day);
      if (changedDay) setDay(dates[0]);
      if (available || query.current || changedDay) {
        clear();
        setError("Availability may have changed. Check slots again.");
      }
    }
    function restored(e) { if (e.persisted) refresh(); }
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", restored);
    const timer = setInterval(() => {
      if (document.hidden || ticket.current) return;
      const next = days();
      if (available?.slots.some(s=>Date.parse(s)<Date.now()+MIN_LEAD) || !next.includes(day)) refresh();
      else setCalendar(old => old.join() === next.join() ? old : next);
    },30000);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
      window.removeEventListener("pageshow",restored);
    };
  },[available,blocked,charger,day,frozen]);

  useEffect(() => {
    if (error && !pending) problem.current?.focus();
    if (result) review.current?.focus();
  },[error,result,pending]);

  function outdated() {
    clear();
    setBlocked(true);
    setError("The rate or charging power changed. Reload the charger and review the new details.");
  }
  async function check() {
    if (ticket.current || blocked || query.current || !plugs.includes(connector)) return;
    clear();
    const c = new AbortController();
    query.current = c;
    setChecking(true);
    try {
      const range = dayWindow(day);
      const data = await bookingRequest("availability",{id:chargerId,vehicleId,connector,...range},c.signal);
      if (c.signal.aborted || query.current !== c) return;
      setAvailable(readSlots(data,range,charger));
      focus(slotPanel);
    } catch (e) {
      if (c.signal.aborted) return;
      if (e?.code === "RATE_CHANGED") outdated();
      else {
        const dates = days();
        setCalendar(dates);
        if (!dates.includes(day)) setDay(dates[0]);
        setError(e?.response ? bookingError(e) : "Unable to verify these slots. Check the date and retry.");
      }
    } finally {
      if (query.current === c) { query.current = null; setChecking(false); }
    }
  }
  async function submit() {
    if (write.current || result || blocked || checking || available?.enabled !== true || document.hidden) return;
    const retry = Boolean(ticket.current);
    if (!retry) {
      if (!interval || !crypto.randomUUID) return;
      try {
        ticket.current = requestBody({chargerId,charger,vehicle,connector,available,start,count},crypto.randomUUID());
      } catch {
        clear();
        setError("That time is no longer available. Check slots again.");
        return;
      }
    }
    const body = ticket.current;
    const c = new AbortController();
    write.current = c;
    setPending(body);
    setSending(true);
    setError("");
    try {
      const response = await bookingRequest("create",body,c.signal);
      if (c.signal.aborted) return;
      setResult(receipt(response,body));
      setPending(null);
    } catch (e) {
      if (c.signal.aborted) return;
      const outcome = submissionOutcome(e);
      if (outcome === "changed" || outcome === "taken" || (!retry && ["recheck","closed"].includes(outcome))) {
        ticket.current = null;
        setPending(null);
        if (outcome === "changed") outdated();
        else { clear(); setError(outcome === "taken" ? "That slot was just taken. Check slots again and choose a new time." : bookingError(e)); }
      } else {
        setError(e?.response?.status===409
          ? "This slot or request conflicts with another booking. Check My bookings before starting another request."
          : "We could not confirm the outcome. Retry this same request or check My bookings.");
      }
    } finally {
      if (!c.signal.aborted) { write.current = null; setSending(false); }
    }
  }

  return <main className="wh-reserve">
    <header><Link className="wh-back-search" to="/discover"><ArrowLeft size={18} aria-hidden="true"/>
      {searchSession?.previous ? "Back to search" : "Find chargers"}</Link>
      <Link to="/bookings">My bookings <ArrowRight size={16} aria-hidden="true"/></Link></header>
    <h1>{result ? "Booking status" : "Book a charging slot"}</h1>
    {!charger && !error && <p role="status">Loading charger and vehicles…</p>}
    {charger && <section className="wh-reserve-station" aria-label="Charger">
      <span className="wh-reserve-zap"><Zap size={23} aria-hidden="true"/></span>
      <div><h2>{charger.city}</h2><p>{charger.chargingType.toUpperCase()} · {charger.powerKW} kW · {charger.connectorTypes.map(p=>CONNECTORS[p]).join(" / ")}</p></div>
      <strong>{rupees(charger.pricePerKWhPaise)}<small> / kWh</small></strong>
    </section>}
    {error && !pending && <div className="wh-reserve-alert" ref={problem} tabIndex={-1} role="alert">
      <p>{error}</p>
      {(!charger || blocked) && isId(chargerId) && <button onClick={reload}>Reload charger</button>}
    </div>}
    {charger && !blocked && (result ?
      <section className="wh-reserve-box wh-reserve-success" ref={review} tabIndex={-1} role="status">
        <h2>{statusLabels[result.status]}</h2>
        <p>{dateLabel(day)} · {timeLabel(interval.startsAt)} – {timeLabel(interval.endsAt)} IST{indiaDate(Date.parse(interval.endsAt))!==day ? " (+1 day)" : ""}</p>
        <p>Electricity estimate {rupees(result.amount)}</p>
        <Link to={"/bookings/"+result.id}>View booking details <ArrowRight aria-hidden="true" size={18}/></Link>
      </section> :
      <div className="wh-reserve-layout">
        <div className="wh-reserve-flow">
          <section className="wh-reserve-box">
            <h2>Vehicle &amp; plug</h2>
            {!vehicles.length ? <><p>Add a vehicle to see compatible charging slots.</p><Link to="/account/vehicles">Add a vehicle</Link></> :
            <>
              {requested && !vehicleId && <p role="status" className="wh-requested-plug">
                {vehicles.some(v => v.plugs.includes(requested))
                  ? "Choose a vehicle for " + CONNECTORS[requested] + "."
                  : "No current vehicle and charger match for " + CONNECTORS[requested] + ". Choose a different vehicle or charger."}
              </p>}
              <label>Vehicle<select value={vehicleId} disabled={frozen} onChange={e=>{
                clear(); const id=e.target.value; setVehicleId(id);
                const options = vehicles.find(v=>v.id===id)?.plugs;
                setConnector(options?.includes(requested) ? requested : single(options));
              }}>
                <option value="">Choose your vehicle</option>
                {vehicles.map(v=><option key={v.id} value={v.id}>{v.name}{v.isDefault ? " · Default" : ""}</option>)}
              </select></label>
              {vehicle && (plugs.length ?
                <label>Connector<select value={connector} disabled={frozen} onChange={e=>{clear();setConnector(e.target.value);}}>
                  <option value="">Select a plug</option>
                  {plugs.map(k=><option value={k} key={k}>{CONNECTORS[k]}</option>)}
                </select></label>
                : <div role="status"><p>This vehicle has no matching plug. Choose a different vehicle or charger.</p><Link to="/account/vehicles">Manage vehicles</Link></div>)}
            </>}
          </section>
          {connector && <section className="wh-reserve-box">
            <h2><Clock3 size={18} aria-hidden="true"/> Charging time</h2>
            <label>Date · India Standard Time<select className="wh-reserve-date" value={day} disabled={frozen}
              onChange={e=>{clear();setDay(e.target.value);}}>
              {calendar.map(d=><option key={d} value={d}>{d===indiaDate() ? "Today · " : ""}{dateLabel(d)}</option>)}
            </select></label>
            <button className="wh-reserve-check" disabled={checking||frozen} onClick={check}>
              {checking ? "Checking…" : available ? "Refresh slots" : "Check available slots"}
            </button>
            {available && <div className="wh-reserve-options" ref={slotPanel} tabIndex={-1}>
              <p role="status">{available.slots.length ? "Choose a start time · IST" : "No slots available. Choose another day."}</p>
              <div className="wh-reserve-slots">
                {available.slots.map(s=><button type="button" key={s} aria-pressed={start===s} disabled={frozen}
                  onClick={()=>{setStart(s);setCount(1);focus(review);}}>{timeLabel(s)}</button>)}
              </div>
            </div>}
          </section>}
        </div>
        <section className="wh-reserve-box wh-reserve-review" ref={review} tabIndex={-1}>
          <h2>Review request</h2>
          {interval ? <>
            <label>Duration<select className="wh-reserve-duration" value={count} disabled={frozen}
              onChange={e=>setCount(Number(e.target.value))}>
              {Array.from({length:maxCount},(_,i)=><option value={i+1} key={i}>{durationLabel(i+1)}</option>)}
            </select></label>
            <p>{vehicle.name} · {CONNECTORS[connector]}</p>
            <strong>{dateLabel(day)}</strong>
            <p>{timeLabel(start)} – {timeLabel(interval.endsAt)} IST{indiaDate(Date.parse(interval.endsAt))!==day ? " (+1 day)" : ""}</p>
            <div className="wh-reserve-cost" aria-live="polite">
              <span>Electricity estimate</span><strong>{rupees(cost.electricityPaise)}</strong>
              <small>Up to {Number(cost.energyKWh.toFixed(3))} kWh at rated power</small>
            </div>
            <p>Actual cost depends on metered usage. Fees and final total are unavailable.</p>
          </> : <p>Pick an available start time to see the duration and estimated electricity cost.</p>}
          <p className="wh-reserve-note"><LockKeyhole size={17} aria-hidden="true"/>The address stays private until the host accepts and the access window opens.</p>
          {available && !available.enabled && <p role="status">Booking requests are currently disabled. You can still review the estimate.</p>}
          {pending && !sending && <div className="wh-reserve-alert" role="alert"><p>{error}</p>
            <p>Keep this tab open. The retry key stays on this page only.</p>
            <Link to="/bookings" target="_blank" rel="noopener noreferrer">Check My bookings</Link></div>}
          {interval && available.enabled && <>
            {!crypto.randomUUID && <p role="alert">Open WattHood over HTTPS to request a booking.</p>}
            <button className="wh-reserve-submit" disabled={sending||!crypto.randomUUID} onClick={submit}>
              {sending ? "Sending…" : pending ? "Retry same request" : "Request booking"}
            </button>
            <p>Host approval required. Sending a request does not confirm a slot.</p>
          </>}
        </section>
      </div>)}
  </main>;
}
