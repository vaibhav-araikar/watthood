import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { bookingRequest, loadVehicles } from "../../utils/authStore.js";
import { CONNECTORS } from "../../utils/charger.js";
import {
  compatibleConnectors,
  dayWindow,
  indiaDate,
  intervalFromSlots,
  bookingError,
  rupees,
  timeLabel,
} from "../../utils/driverBooking.js";
import useAuth from "../../hooks/useAuth.js";
import "./DriverBookingPage.css";
export default function DriverBookingPage() {
  const { chargerId } = useParams();
  const { user } = useAuth();
  return <BookingForm key={`${user?.id}:${chargerId}`} chargerId={chargerId} />;
}
function BookingForm({ chargerId }) {
  const [charger, setCharger] = useState(null),
    [vehicles, setVehicles] = useState([]),
    [vehicleId, setVehicleId] = useState(""),
    [connector, setConnector] = useState("");
  const [day, setDay] = useState(() => indiaDate()),
    [availability, setAvailability] = useState(null),
    [start, setStart] = useState(""),
    [count, setCount] = useState(1);
  const [loading, setLoading] = useState(true),
    [checking, setChecking] = useState(false),
    [sending, setSending] = useState(false),
    [error, setError] = useState(""),
    [result, setResult] = useState(null),
    [pending, setPending] = useState(null);
  const controller = useRef(null),
    submission = useRef(null),
    lock = useRef(false);
  const vehicle = vehicles.find((v) => v.id === vehicleId),
    connectors = compatibleConnectors(vehicle, charger);
  useEffect(() => {
    const c = new AbortController();
    Promise.all([
      bookingRequest("details", chargerId, c.signal),
      loadVehicles(c.signal),
    ])
      .then(([ch, vs]) => {
        if (!c.signal.aborted) {
          setCharger(ch);
          setVehicles(vs);
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(bookingError(e));
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => {
      c.abort();
      controller.current?.abort();
      submission.current?.abort();
    };
  }, [chargerId]);
  function reset() {
    controller.current?.abort();
    setChecking(false);
    setAvailability(null);
    setStart("");
    setCount(1);
    setError("");
  }
  async function check() {
    reset();
    const c = new AbortController();
    controller.current = c;
    setChecking(true);
    try {
      const range = dayWindow(day);
      const data = await bookingRequest(
        "availability",
        { id: chargerId, vehicleId, connector, ...range },
        c.signal,
      );
      if (!c.signal.aborted) {
        if (!Array.isArray(data.slots) || data.slotMinutes !== 30)
          throw Error("Unexpected availability");
        setAvailability(data);
      }
    } catch (e) {
      if (!c.signal.aborted)
        setError(
          e.response
            ? bookingError(e)
            : "Unable to check availability. Choose another date or retry.",
        );
    } finally {
      if (!c.signal.aborted) setChecking(false);
    }
  }
  let interval = null;
  try {
    if (availability && start)
      interval = intervalFromSlots(availability.slots, start, count);
  } catch {
    /* Invalid or non-contiguous selection. */
  }
  async function submit() {
    if (
      lock.current ||
      result ||
      !availability?.bookingEnabled ||
      (!pending && !interval)
    )
      return;
    lock.current = true;
    setSending(true);
    setError("");
    const c = new AbortController();
    submission.current = c;
    try {
      const body = pending || {
        chargerId,
        vehicleId,
        connector,
        ...interval,
        idempotencyKey: crypto.randomUUID(),
      };
      setPending(body);
      const response = await bookingRequest("create", body, c.signal);
      if (!c.signal.aborted) {
        if (!response.id) throw Error("Unexpected reservation response");
        setResult(response);
        setPending(null);
      }
    } catch (e) {
      if (!c.signal.aborted) setError(bookingError(e));
    } finally {
      lock.current = false;
      if (!c.signal.aborted) setSending(false);
    }
  }
  const frozen = Boolean(pending || sending || result);
  return (
    <main className="wh-booking">
      <Link to="/discover">← Back to discovery</Link>
      <h1>Book a charging slot</h1>
      <p className="wh-booking-muted">
        Times are shown in India Standard Time (IST). Host approval is required.
      </p>
      {error && (
        <p role="alert" className="wh-booking-error">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status">Loading charger and vehicles…</p>
      ) : (
        charger && (
          <>
            <section className="wh-booking-card">
              <h2>
                {charger.chargingType?.toUpperCase()} charger ·{" "}
                {charger.powerKW} kW
              </h2>
              <p>
                {charger.city} · {rupees(charger.pricePerKWhPaise)}/kWh
              </p>
              <p className="wh-booking-muted">
                Exact installation address stays private until authorized
                access.
              </p>
            </section>
            {result ? (
              <section className="wh-booking-card" role="status">
                <h2>Booking request received</h2>
                <p>Reference: {result.id}</p>
                <p>
                  Status:
                  {result.status}
                </p>
                <p>
                  Electricity estimate:{" "}
                  {rupees(result.estimate?.electricityPaise)}
                </p>
                <Link to="/bookings">View my bookings</Link>
                <Link to="/discover">Return to discovery</Link>
              </section>
            ) : (
              <>
                <section className="wh-booking-card">
                  <h2>1. Vehicle & connector</h2>
                  {!vehicles.length && (
                    <p>
                      No registered vehicles.{" "}
                      <Link to="/account/vehicles">Add a vehicle</Link>.
                    </p>
                  )}
                  <label>
                    Vehicle
                    <select
                      disabled={frozen}
                      value={vehicleId}
                      onChange={(e) => {
                        reset();
                        setVehicleId(e.target.value);
                        setConnector("");
                      }}
                    >
                      <option value="">Choose your vehicle</option>
                      {vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.nickname || `${v.manufacturer} ${v.model}`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Connector
                    <select
                      disabled={frozen || !vehicle}
                      value={connector}
                      onChange={(e) => {
                        reset();
                        setConnector(e.target.value);
                      }}
                    >
                      <option value="">Choose connector</option>
                      {connectors.map((c) => (
                        <option key={c} value={c}>
                          {CONNECTORS[c] || c}
                        </option>
                      ))}
                    </select>
                  </label>
                  {vehicle && !connectors.length && (
                    <p>No compatible connector.</p>
                  )}
                </section>
                <section className="wh-booking-card">
                  <h2>2. Schedule</h2>
                  <label>
                    Date
                    <input
                      type="date"
                      min={indiaDate()}
                      max={indiaDate(Date.now() + 7 * 86400000)}
                      value={day}
                      disabled={frozen}
                      onChange={(e) => {
                        reset();
                        setDay(e.target.value);
                      }}
                    />
                  </label>
                  <button
                    disabled={!vehicleId || !connector || checking || frozen}
                    onClick={check}
                  >
                    {checking ? "Checking…" : "Check available slots"}
                  </button>
                  {availability && (
                    <>
                      <p role="status">
                        {availability.slots.length} available 30-minute slots.
                        Availability may change.
                      </p>
                      {!availability.bookingEnabled && (
                        <p className="wh-booking-muted">
                          Booking submission is disabled in this environment.
                        </p>
                      )}
                      <div className="wh-booking-slots">
                        {availability.slots.map((s) => (
                          <button
                            key={s}
                            type="button"
                            aria-pressed={start === s}
                            disabled={frozen}
                            onClick={() => setStart(s)}
                          >
                            {timeLabel(s)}
                          </button>
                        ))}
                      </div>
                      <label>
                        Duration
                        <select
                          disabled={frozen || !start}
                          value={count}
                          onChange={(e) => setCount(Number(e.target.value))}
                        >
                          {Array.from({ length: 16 }, (_, i) => (
                            <option key={i} value={i + 1}>
                              {(i + 1) * 30} minutes
                            </option>
                          ))}
                        </select>
                      </label>
                      {start && !interval && (
                        <p>Choose consecutive available slots.</p>
                      )}
                    </>
                  )}
                </section>
                <section className="wh-booking-card">
                  <h2>3. Review request</h2>
                  {interval && (
                    <>
                      <p>
                        {day} · {timeLabel(interval.startsAt)}–
                        {timeLabel(interval.endsAt)} IST
                      </p>
                      <p>
                        Approximate electricity estimate:{" "}
                        {rupees(
                          Math.round(
                            (availability.estimatePerSlot?.energyKWh ?? NaN) *
                              count *
                              charger.pricePerKWhPaise,
                          ),
                        )}
                      </p>
                    </>
                  )}
                  <p className="wh-booking-muted">
                    Platform fee and final total are not available yet. Actual
                    electricity charges depend on metered usage.
                  </p>
                  {pending && (
                    <p role="status">
                      Submission is unresolved. Retry uses the same request key.
                      Do not leave or reload this page until its outcome is
                      known; the retry key is kept in this page only.
                    </p>
                  )}
                  <button
                    disabled={
                      sending ||
                      !availability?.bookingEnabled ||
                      (!interval && !pending)
                    }
                    onClick={submit}
                  >
                    {sending
                      ? "Submitting…"
                      : pending
                        ? "Retry same request"
                        : "Request booking"}
                  </button>
                </section>
              </>
            )}
          </>
        )
      )}
    </main>
  );
}
