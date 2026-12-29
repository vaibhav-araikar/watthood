import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { discoveryRequest } from "../../utils/authStore.js";
import { CONNECTORS } from "../../utils/charger.js";
import { defaultFilters, position, searchParams, priceLabel, sameListing } from "../../utils/discovery.js";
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
  const formRef = useRef(null), searchRef = useRef(null), detailRef = useRef(null);
  const currentList = useRef(null), mounted = useRef(false), locationVersion = useRef(0);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; locationVersion.current++; searchRef.current?.abort(); detailRef.current?.abort(); }; }, []);
  // Every edit starts a new search context, even when the next input is invalid.
  // Some adapters may still resolve a promise after aborting the request.
  function clearResults() {
    currentList.current = null;
    searchRef.current?.abort();
    detailRef.current?.abort();
    searchRef.current = null;
    detailRef.current = null;
    setChargers([]);
    setSelected(null);
    setDetails(null);
    setError("");
    setDetailError("");
    setBusy(false);
    setDetailBusy(false);
    setSearched(false);
    setMobileResults(false);
  }
  function chooseLocation(p, label = "Selected map area") {
    locationVersion.current++;
    clearResults();
    setLocating(false);
    const point = position(p?.lat, p?.lng);
    setCenter(point);
    setCoords(point ? { lat: String(point.lat), lng: String(point.lng) } : { lat: "", lng: "" });
    setLocationLabel(point ? label : "");
    if (!point) setError("Select a valid search location.");
  }
  function editCoordinate(key, value) {
    locationVersion.current++;
    clearResults();
    setLocating(false);
    setCenter(null);
    setLocationLabel("Manual coordinates");
    setCoords(old => ({ ...old, [key]: value }));
  }
  // A late place lookup must not overwrite a newer map click, GPS fix or manual edit.
  function startLookup() {
    const version = ++locationVersion.current;
    clearResults();
    setCenter(null);
    setCoords({ lat: "", lng: "" });
    setLocationLabel("Finding location…");
    setLocating(true);
    return (point, label) => {
      if (!mounted.current || version !== locationVersion.current) return;
      if (point) chooseLocation(point, label);
      else {
        locationVersion.current++;
        setLocating(false);
        setLocationLabel("");
        setError(label);
      }
    };
  }
  function gps() {
    const finish = startLookup();
    const failed = () => finish(null, "Location unavailable. Choose a map location or enter coordinates.");
    try {
      if (!navigator.geolocation) return failed();
      navigator.geolocation.getCurrentPosition(result => {
        finish({ lat: result.coords.latitude, lng: result.coords.longitude }, "Current location");
      }, failed, { timeout: 10000, maximumAge: 0 });
    } catch { failed(); }
  }
  async function search(e, override) {
    e?.preventDefault();
    if (locating && !override) return;
    locationVersion.current++;
    setLocating(false);
    clearResults();
    if (Array.from(formRef.current?.elements ?? []).some(el => el.validity?.badInput)) {
      setError("Finish entering the number or clear the field.");
      return;
    }
    let params;
    const p = override || position(coords.lat, coords.lng);
    try { params = searchParams(p, filters); }
    catch (err) { setError(err.message); return; }
    const controller = new AbortController();
    searchRef.current = controller;
    setBusy(true);
    setCenter(p);
    try {
      const result = await discoveryRequest("nearby", params, controller.signal);
      if (controller.signal.aborted) return;
      currentList.current = result;
      setChargers(result);
      setSearched(true);
    } catch (err) {
      if (!controller.signal.aborted) setError(err.response?.status === 429 ? "Too many searches. Please try again later." : "Unable to search chargers. Please try again.");
    } finally {
      if (searchRef.current === controller) {
        searchRef.current = null;
        setBusy(false);
      }
    }
  }
  async function select(id) {
    // Ignore a click already queued by a marker from an earlier render.
    if (!mounted.current || currentList.current !== chargers) return;
    const card = chargers.find(c => c._id === id);
    if (!card || searchRef.current || !searched) return;
    detailRef.current?.abort();
    const controller = new AbortController();
    detailRef.current = controller;
    setMobileResults(true);
    setSelected(id);
    setDetails(null);
    setDetailError("");
    setDetailBusy(true);
    function removeStale(message) {
      setSelected(null);
      setDetailError(message);
      const remaining = chargers.filter(c => c._id !== id);
      currentList.current = remaining;
      setChargers(remaining);
    }
    try {
      const result = await discoveryRequest("details", id, controller.signal);
      if (controller.signal.aborted) return;
      if (!sameListing(card, result)) removeStale("Charger details changed. Search again for current availability and price.");
      else setDetails(result);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err.response?.status === 404) removeStale("This charger is no longer available. Search again.");
      else setDetailError("Unable to load charger details.");
    } finally {
      if (detailRef.current === controller) {
        detailRef.current = null;
        setDetailBusy(false);
      }
    }
  }
  function field(key, value) {
    clearResults();
    setFilters(old => ({ ...old, [key]: value }));
  }
  function resetFilters() {
    clearResults();
    setFilters(defaultFilters);
    setFiltersOpen(true);
  }
  return <main className="wh-discovery">
    <header><Link to="/">← WattHood</Link><h1>Find a charger</h1><p>Explore verified private EV chargers near your selected area.</p></header>
    <form ref={formRef} noValidate onSubmit={search} className="wh-discovery-filters">
      <div className="wh-discovery-locationbar">
        <PlaceSearch onStart={startLookup} />
        <button type="button" onClick={gps} disabled={locating}>{locating ? "Finding location…" : "Use my location"}</button>
        <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(v => !v)}>Filters {filtersOpen ? "−" : "+"}</button>
        <button className="wh-discovery-primary" type="submit" disabled={busy || locating}>{busy ? "Searching…" : "Search chargers"}</button>
      </div>
      <p className="wh-discovery-locationlabel" role="status">{locationLabel || "Choose a place, use GPS or click the map."}</p>
      <details className="wh-discovery-manual"><summary>Enter coordinates manually</summary><div className="wh-discovery-filtergrid">
      <label>Latitude<input type="number" step="any" min="-90" max="90" value={coords.lat} onChange={e => editCoordinate("lat", e.target.value)} /></label>
      <label>Longitude<input type="number" step="any" min="-180" max="180" value={coords.lng} onChange={e => editCoordinate("lng", e.target.value)} /></label>
      </div></details>
      <div className="wh-discovery-filtergrid" hidden={!filtersOpen}>
      <label>Radius (km)<input type="number" min="1" max="50" required value={filters.radiusKm} onChange={e => field("radiusKm",e.target.value)} /></label>
      <label>Connector<select value={filters.connector} onChange={e => field("connector",e.target.value)}><option value="">Any connector</option>{Object.entries(CONNECTORS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Charging type<select value={filters.chargingType} onChange={e => field("chargingType",e.target.value)}><option value="">Any type</option><option value="ac">AC</option><option value="dc">DC</option></select></label>
      <label>Minimum power (kW)<input type="number" min="0.1" max="500" step="0.1" value={filters.minPowerKW} onChange={e => field("minPowerKW",e.target.value)} /></label>
      <label>Max price (₹/kWh)<input type="number" min="0.01" max="100" step="0.01" value={filters.maxPrice} onChange={e => field("maxPrice",e.target.value)} /></label>
      <button type="button" onClick={resetFilters}>Reset filters</button>
      </div>
    </form>
    {error && <p role="alert" className="wh-discovery-error">{error}</p>}
    <div className="wh-discovery-workspace">
      <section className={`wh-discovery-results ${mobileResults ? "is-expanded" : ""}`} aria-label="Charger results" aria-busy={busy}>
        <button type="button" className="wh-discovery-mobile-toggle" aria-expanded={mobileResults} onClick={() => setMobileResults(v => !v)}>{mobileResults ? "Collapse results" : "Show charger results"}</button>
        <h2>{searched ? `${chargers.length} chargers found${chargers.length === 50 ? " (result limit)" : ""}` : "Nearby chargers"}</h2>
        {busy ? <p role="status">Searching verified chargers…</p> : !searched ? <p>Select a search location and apply filters.</p> : !chargers.length && !detailError ? <div className="wh-discovery-empty"><strong>No chargers in this search</strong><p>Try a larger radius or fewer filters.</p><button type="button" onClick={resetFilters}>Reset filters</button></div> : null}
        {chargers.map(c => <button type="button" key={c._id} className="wh-discovery-card" aria-pressed={selected === c._id} onClick={() => select(c._id)}><strong>{c.chargingType?.toUpperCase()} charger · {c.powerKW} kW</strong><span>{c.city || "Area unavailable"} · {c.distanceBandKm === 0 ? "Same approximate area" : `approx. within ${c.distanceBandKm} km`}</span><span>{(c.connectorTypes || []).map(k => CONNECTORS[k] || k).join(", ")}</span><span>{priceLabel(c.pricePerKWhPaise)}</span></button>)}
        {detailBusy && <p role="status">Loading charger details…</p>}{detailError && <p role="alert">{detailError}</p>}
        {details && <article className="wh-discovery-details"><h3>Charger details</h3><p>{details.city} · {details.chargingType?.toUpperCase()} · {details.powerKW} kW</p><p>{(details.connectorTypes || []).map(k => CONNECTORS[k] || k).join(", ")}</p><p>{priceLabel(details.pricePerKWhPaise)}</p><p>Exact address is private. Availability may change.</p><Link to={`/book/${selected}`}>Check booking availability</Link></article>}
      </section>
      <DiscoveryMap center={center} chargers={chargers} selectedId={selected} onSelect={select} onLocation={chooseLocation} onSearchArea={p => { chooseLocation(p); search(null, p); }} busy={busy} />
    </div>
    <p className="wh-discovery-note">Prices shown are listed electricity prices. Booking availability and activation are checked by the server.</p>
  </main>;
}
