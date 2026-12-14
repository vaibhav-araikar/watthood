import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { discoveryRequest } from "../../utils/authStore.js";
import { CONNECTORS } from "../../utils/charger.js";
import { defaultFilters, position, searchParams, priceLabel } from "../../utils/discovery.js";
import PlaceSearch from "./PlaceSearch.jsx";
import DiscoveryMap from "./DiscoveryMap.jsx";
import "./DiscoveryPage.css";
export default function DiscoveryPage() {
  const [coords, setCoords] = useState({lat: "", lng: ""});
  const [filters, setFilters] = useState(defaultFilters);
  const [center, setCenter] = useState(null), [chargers, setChargers] = useState([]);
  const [selected, setSelected] = useState(null), [details, setDetails] = useState(null);
  const [busy, setBusy] = useState(false), [searched, setSearched] = useState(false);
  const [error, setError] = useState(""), [detailError, setDetailError] = useState(""), [detailBusy, setDetailBusy] = useState(false);
  const [locationLabel, setLocationLabel] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobileResults, setMobileResults] = useState(false);
  const [locating, setLocating] = useState(false);
  const searchRef = useRef(null), detailRef = useRef(null), mounted = useRef(false), locationVersion = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; locationVersion.current++; searchRef.current?.abort(); detailRef.current?.abort(); }; }, []);
  function chooseLocation(p, label = "Selected map area") { locationVersion.current++; setLocationLabel(label); setLocating(false); setCoords({lat: String(p.lat), lng: String(p.lng)}); setCenter(p); }
  function gps() {
    if (!navigator.geolocation) { setError("Location unavailable. Enter coordinates or select the map."); return; }
    const version = ++locationVersion.current; setLocating(true); setError("");
    navigator.geolocation.getCurrentPosition(result => {
      if (!mounted.current || locationVersion.current !== version) return;
      chooseLocation({lat: result.coords.latitude, lng: result.coords.longitude}, "Current location");
    }, () => { if (mounted.current && locationVersion.current === version) { setLocating(false); setError("Location permission unavailable. Choose a map location or enter coordinates."); } }, { timeout: 10000, maximumAge: 0 });
  }
  async function search(e, override) {
    e?.preventDefault(); locationVersion.current++; setLocating(false);
    let params; const p = override || position(coords.lat, coords.lng);
    try { params = searchParams(p, filters); } catch (err) { setError(err.message); return; }
    searchRef.current?.abort(); detailRef.current?.abort();
    const controller = new AbortController(); searchRef.current = controller;
    setBusy(true); setError(""); setSearched(false); setCenter(p); setChargers([]); setSelected(null); setDetails(null); setDetailError(""); setDetailBusy(false);
    try { const result = await discoveryRequest("nearby", params, controller.signal); if (!controller.signal.aborted) { setChargers(result); setSearched(true); } }
    catch (err) { if (!controller.signal.aborted) setError(err.response?.status === 429 ? "Too many searches. Please try again later." : "Unable to search chargers. Please try again."); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  async function select(id) {
    detailRef.current?.abort(); const controller = new AbortController(); detailRef.current = controller;
    setMobileResults(true); setSelected(id); setDetails(null); setDetailError(""); setDetailBusy(true);
    try { const result = await discoveryRequest("details", id, controller.signal); if (!controller.signal.aborted) setDetails(result); }
    catch (err) { if (!controller.signal.aborted) { setDetailError(err.response?.status === 404 ? "This charger is no longer available. Search again." : "Unable to load charger details."); if (err.response?.status === 404) setChargers(old => old.filter(c => c._id !== id)); } }
    finally { if (!controller.signal.aborted) setDetailBusy(false); }
  }
  const field = (key, value) => setFilters(old => ({...old, [key]: value}));
  return <main className="wh-discovery">
    <header><Link to="/">← WattHood</Link><h1>Find a charger</h1><p>Explore verified private EV chargers near your selected area.</p></header>
    <form noValidate onSubmit={search} className="wh-discovery-filters">
      <div className="wh-discovery-locationbar">
        <PlaceSearch onLocation={chooseLocation} />
        <button type="button" onClick={gps} disabled={locating}>{locating ? "Finding location…" : "Use my location"}</button>
        <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(v => !v)}>Filters {filtersOpen ? "−" : "+"}</button>
        <button className="wh-discovery-primary" type="submit" disabled={busy}>{busy ? "Searching…" : "Search chargers"}</button>
      </div>
      <p className="wh-discovery-locationlabel" role="status">{locationLabel || "Choose a place, use GPS or click the map."}</p>
      <details className="wh-discovery-manual"><summary>Enter coordinates manually</summary><div className="wh-discovery-filtergrid">
      <label>Latitude<input type="number" step="any" min="-90" max="90" value={coords.lat} onChange={e => {locationVersion.current++; setLocating(false); setLocationLabel("Manual coordinates"); setCoords(old => ({...old,lat:e.target.value}));}} /></label>
      <label>Longitude<input type="number" step="any" min="-180" max="180" value={coords.lng} onChange={e => {locationVersion.current++; setLocating(false); setLocationLabel("Manual coordinates"); setCoords(old => ({...old,lng:e.target.value}));}} /></label>
      </div></details>
      <div className="wh-discovery-filtergrid" hidden={!filtersOpen}>
      <label>Radius (km)<input type="number" min="1" max="50" required value={filters.radiusKm} onChange={e => field("radiusKm",e.target.value)} /></label>
      <label>Connector<select value={filters.connector} onChange={e => field("connector",e.target.value)}><option value="">Any connector</option>{Object.entries(CONNECTORS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Charging type<select value={filters.chargingType} onChange={e => field("chargingType",e.target.value)}><option value="">Any type</option><option value="ac">AC</option><option value="dc">DC</option></select></label>
      <label>Minimum power (kW)<input type="number" min="0.1" max="500" step="0.1" value={filters.minPowerKW} onChange={e => field("minPowerKW",e.target.value)} /></label>
      <label>Max price (₹/kWh)<input type="number" min="0.01" max="100" step="0.01" value={filters.maxPrice} onChange={e => field("maxPrice",e.target.value)} /></label>
      <button type="button" onClick={() => setFilters(defaultFilters)}>Reset filters</button>
      </div>
    </form>
    {error && <p role="alert" className="wh-discovery-error">{error}</p>}
    <div className="wh-discovery-workspace">
      <section className={`wh-discovery-results ${mobileResults ? "is-expanded" : ""}`} aria-label="Charger results" aria-busy={busy}>
        <button type="button" className="wh-discovery-mobile-toggle" aria-expanded={mobileResults} onClick={() => setMobileResults(v => !v)}>{mobileResults ? "Collapse results" : "Show charger results"}</button>
        <h2>{searched ? `${chargers.length} chargers found${chargers.length === 50 ? " (result limit)" : ""}` : "Nearby chargers"}</h2>
        {busy ? <p role="status">Searching verified chargers…</p> : !searched ? <p>Select a search location and apply filters.</p> : !chargers.length ? <div className="wh-discovery-empty"><strong>No chargers in this search</strong><p>Try a larger radius or fewer filters.</p><button type="button" onClick={() => {setFilters(defaultFilters); setFiltersOpen(true);}}>Reset filters</button></div> : null}
        {chargers.map(c => <button type="button" key={c._id} className="wh-discovery-card" aria-pressed={selected === c._id} onClick={() => select(c._id)}><strong>{c.chargingType?.toUpperCase()} charger · {c.powerKW} kW</strong><span>{c.city || "Area unavailable"} · approx. within {c.distanceBandKm} km</span><span>{(c.connectorTypes || []).map(k => CONNECTORS[k] || k).join(", ")}</span><span>{priceLabel(c.pricePerKWhPaise)}</span></button>)}
        {detailBusy && <p role="status">Loading charger details…</p>}{detailError && <p role="alert">{detailError}</p>}
        {details && <article className="wh-discovery-details"><h3>Charger details</h3><p>{details.city} · {details.chargingType?.toUpperCase()} · {details.powerKW} kW</p><p>{(details.connectorTypes || []).map(k => CONNECTORS[k] || k).join(", ")}</p><p>{priceLabel(details.pricePerKWhPaise)}</p><p>Exact address is private. Availability may change.</p><Link to={`/book/${selected}`}>Check booking availability</Link></article>}
      </section>
      <DiscoveryMap center={center} chargers={chargers} selectedId={selected} onSelect={select} onLocation={chooseLocation} onSearchArea={p => { chooseLocation(p); search(null, p); }} busy={busy} />
    </div>
    <p className="wh-discovery-note">Prices shown are listed electricity prices. Booking availability and activation are checked by the server.</p>
  </main>;
}
