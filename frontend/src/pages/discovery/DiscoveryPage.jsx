import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowLeftRight, CarFront, ChevronDown, X, ArrowLeft, ArrowRight, ChevronRight, MapPin, Map as MapIcon, LocateFixed, Search, SlidersHorizontal, Zap } from "lucide-react";
import { discoveryRequest } from "../../utils/authStore.js";
import { CONNECTORS } from "../../utils/charger.js";
import useAuth from "../../hooks/useAuth.js";
import {
  chooseRadius, editRadius, listingDistance, radiusChoices, radiusError,
  radiusLabel, savedSearch, widerSearch,
} from "../../utils/discoveryRadius.js";
import { position, searchParams, priceLabel, sameListing } from "../../utils/discovery.js";
import { filterCount, locateOnce, nearbyList, ranked, requestError } from "../../utils/nearby.js";
import { canBookPlug, matchesFilter, plugHint } from "../../utils/vehiclePlugs.js";
import { useSearchSession } from "../../context/SearchSession.jsx";
import { sameTabClick, searchSettings, settingsLabel } from "../../utils/searchResume.js";
import VehiclePlugPicker from "./VehiclePlugPicker.jsx";
import ChargerCompare from "./ChargerCompare.jsx";
import PlaceSearch from "./PlaceSearch.jsx";
import DiscoveryMap from "./DiscoveryMap.jsx";
import "./DiscoveryPage.css";

const connectorLabel = c => c.connectorTypes.map(k => CONNECTORS[k]).join(" · ");
function Listing({ card, expanded, onClick, unit }) {
  return <button type="button" className="wh-discovery-card" aria-expanded={expanded} onClick={onClick}>
    <span className="wh-station-icon"><Zap aria-hidden="true" size={22}/></span>
    <span className="wh-station-copy">
      <strong>{card.city}</strong>
      <span>{listingDistance(card.distanceBandKm, unit)}</span>
      <span className="wh-station-spec">{card.chargingType.toUpperCase()} · {card.powerKW} kW · {connectorLabel(card)}</span>
      <b>{priceLabel(card.pricePerKWhPaise)}</b>
    </span>
    <ChevronRight size={19} aria-hidden="true"/>
  </button>;
}

export default function DiscoveryPage() {
  const [coords, setCoords] = useState({lat:"",lng:""});
  const { accountPreferences } = useAuth();
  // Follow saved settings until the first interaction. An in-flight search,
  // GPS prompt or edited field keeps its own units until an explicit reset.
  const { previous, setPrevious } = useSearchSession() ?? {};
  const [draft, setDraft] = useState(() => previous?.draft ?? null);
  const [resumed, setResumed] = useState(() => Boolean(previous));
  const locationButton = useRef(null);
  const current = draft ?? savedSearch(accountPreferences);
  const { filters, unit, preferredKm, radiusText } = current;
  const radius = radiusLabel(Number(filters.radiusKm), unit);
  const wider = widerSearch(current);
  const keepSearch = () => setDraft(previous => previous ?? current);
  const [center, setCenter] = useState(null), [chargers, setChargers] = useState([]);
  const [selected, setSelected] = useState(null), [details, setDetails] = useState(null);
  const [busy, setBusy] = useState(false), [searched, setSearched] = useState(false);
  const [error, setError] = useState(""), [detailError, setDetailError] = useState(""), [detailBusy, setDetailBusy] = useState(false);
  const [locationLabel, setLocationLabel] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false), [mapOpen, setMapOpen] = useState(false);
  const [placeOpen, setPlaceOpen] = useState(false), [locating, setLocating] = useState(false);
  const [plugOpen, setPlugOpen] = useState(false);
  const dismissPlugs = useCallback(() => setPlugOpen(false), []);
  const plugTrigger = useRef(null);
  const [comparing, setComparing] = useState(false);
  const compareOrigin = useRef(null), compareToggle = useRef(null);
  const [order, setOrder] = useState(() => previous?.order ?? "distance");
  // Read the previous settings only on entry. StrictMode may replay this effect.
  useLayoutEffect(() => {
    if (resumed) setPrevious?.(null);
  }, [resumed, setPrevious]);
  const formRef = useRef(null), searchRef = useRef(null), detailRef = useRef(null);
  const currentList = useRef(null), mounted = useRef(false), locationVersion = useRef(0);
  const pendingDetail = useRef(null), cancelGPS = useRef(null), panel = useRef(null), resultArea = useRef(null), manual = useRef(null);
  const count = filterCount(filters, preferredKm);
  // The first tap may arrive before passive effects, especially with cached permissions.
  useLayoutEffect(() => {
    mounted.current = true;
    const suspend = () => {
      cancelLookup();
      clearResults();
      setCoords({lat:"",lng:""});
      setCenter(null);
      setLocationLabel("");
      setMapOpen(false);
      setPlaceOpen(false);
      setError("");
    };
    window.addEventListener("pagehide", suspend);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", suspend);
      locationVersion.current++;
      cancelGPS.current?.();
      searchRef.current?.abort();
      detailRef.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (selected || detailError) panel.current?.focus({preventScroll:false});
  }, [selected, detailError]);
  useEffect(() => {
    if (searched && window.matchMedia("(max-width: 800px)").matches) {
      resultArea.current?.scrollIntoView({block:"start",behavior:"instant"});
    }
  }, [searched]);

  function cancelLookup() {
    locationVersion.current++;
    cancelGPS.current?.();
    cancelGPS.current = null;
    setLocating(false);
    setLocationLabel(old => old === "Finding location…" ? "" : old);
  }
  function clearDetails() {
    compareOrigin.current = null;
    pendingDetail.current = null;
    detailRef.current?.abort();
    detailRef.current = null;
    setSelected(null);
    setDetails(null);
    setDetailError("");
    setDetailBusy(false);
  }
  function clearResults() {
    setResumed(false);
    setComparing(false);
    setPlugOpen(false);
    currentList.current = null;
    searchRef.current?.abort();
    searchRef.current = null;
    clearDetails();
    setChargers([]);
    setError("");
    setBusy(false);
    setSearched(false);
  }
  function chooseLocation(p, label = "Selected map area") {
    keepSearch();
    cancelLookup();
    clearResults();
    const point = position(p?.lat, p?.lng);
    setCenter(point);
    setCoords(point ? {lat:String(point.lat),lng:String(point.lng)} : {lat:"",lng:""});
    setLocationLabel(point ? label : "");
    if (!point) setError("Select a valid search location.");
    return point;
  }
  function editCoordinate(key, value) {
    keepSearch();
    cancelLookup();
    clearResults();
    setCenter(null);
    setLocationLabel("Manual coordinates");
    setCoords(old => ({...old,[key]:value}));
  }
  function startLookup() {
    keepSearch();
    cancelLookup();
    const version = locationVersion.current;
    clearResults();
    setCenter(null);
    setCoords({lat:"",lng:""});
    setLocationLabel("Finding location…");
    setLocating(true);
    return (point, label) => {
      if (!mounted.current || version !== locationVersion.current) return;
      if (point) {
        const next = chooseLocation(point, label);
        if (next) {
          setPlaceOpen(false);
          if (manual.current) manual.current.open = false;
          search(null, next);
        }
      } else {
        cancelLookup();
        setLocationLabel("");
        setError(label);
      }
    };
  }
  function gps() {
    if (locating || busy || searchRef.current) return;
    setPlaceOpen(false);
    const finish = startLookup();
    try { cancelGPS.current = locateOnce(navigator.geolocation, finish); }
    catch { finish(null, "Location unavailable. Choose a place or use the map."); }
  }
  async function search(e, override, nextFilters = filters) {
    e?.preventDefault();
    if (!override && (locating || searchRef.current)) return;
    keepSearch();
    cancelLookup();
    clearResults();
    if (Array.from(formRef.current?.elements ?? []).some(el => el.validity?.badInput && !(override && manual.current?.contains(el)))) {
      setFiltersOpen(true);
      setError("Finish entering the number or clear the field.");
      return;
    }
    const p = override || position(coords.lat, coords.lng);
    if (!p) { setError("Use your location, choose a place or select a point on the map first."); return; }
    if (!nextFilters.radiusKm) {
      setFiltersOpen(true);
      setError(radiusError(unit));
      return;
    }
    let params;
    try { params = searchParams(p, nextFilters); }
    catch (err) { setFiltersOpen(true); setError(err.message); return; }
    const controller = new AbortController();
    searchRef.current = controller;
    setBusy(true);
    setCenter(p);
    try {
      const rows = await discoveryRequest("nearby", params, controller.signal);
      if (controller.signal.aborted || searchRef.current !== controller) return;
      const result = nearbyList(rows);
      if (!matchesFilter(result, params.connector)) {
        setError("The results did not match the selected connector. Try again.");
        return;
      }
      currentList.current = result;
      setChargers(result);
      setFiltersOpen(false);
      setSearched(true);
    } catch (err) {
      if (!controller.signal.aborted) setError(requestError(err, navigator.onLine === false));
    } finally {
      if (searchRef.current === controller) {
        searchRef.current = null;
        setBusy(false);
      }
    }
  }
  async function select(id, origin = null) {
    if (!mounted.current || currentList.current !== chargers || !searched || searchRef.current) return;
    const card = chargers.find(c => c._id === id);
    if (!card) return;
    if (pendingDetail.current === id || (id === selected && (details || detailBusy))) { panel.current?.focus(); return; }
    clearDetails();
    compareOrigin.current = origin;
    const controller = new AbortController();
    pendingDetail.current = id;
    detailRef.current = controller;
    setSelected(id);
    setDetailBusy(true);
    function removeStale(message) {
      setComparing(false);
      compareOrigin.current = null;
      setSelected(null);
      setDetailError(message);
      const remaining = chargers.filter(c => c._id !== id);
      currentList.current = remaining;
      setChargers(remaining);
    }
    try {
      const result = await discoveryRequest("details", id, controller.signal);
      if (controller.signal.aborted || detailRef.current !== controller) return;
      if (!sameListing(card, result)) removeStale("Charger details changed. Search again for current availability and price.");
      else setDetails(card);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err.response?.status === 404) removeStale("This charger is no longer available. Search again.");
      else setDetailError(requestError(err, navigator.onLine === false));
    } finally {
      if (detailRef.current === controller) {
        pendingDetail.current = null;
        detailRef.current = null;
        setDetailBusy(false);
      }
    }
  }
  function changeSearch(next) {
    cancelLookup();
    clearResults();
    setDraft(next);
  }
  function field(key, value) {
    changeSearch({ ...current, filters: { ...filters, [key]: value } });
  }
  function pickPlug(code) {
    dismissPlugs();
    if (code !== filters.connector) field("connector", code);
    plugTrigger.current?.focus({preventScroll:true});
  }
  function startFresh() {
    cancelLookup();
    clearResults();
    setDraft(null);
    setOrder("distance");
    setFiltersOpen(false);
    setPlaceOpen(false);
    setMapOpen(false);
    if (manual.current) manual.current.open = false;
    locationButton.current?.focus();
  }
  function rememberSearch(event) {
    if (setPrevious && sameTabClick(event)) setPrevious(searchSettings(current, order));
  }
  function resetFilters() {
    if (!filtersOpen) formRef.current?.scrollIntoView({block:"start",behavior:"instant"});
    cancelLookup();
    clearResults();
    setDraft(null);
    setFiltersOpen(true);
  }
  function expandRadius() {
    if (!wider || searchRef.current) return;
    setDraft(wider);
    search(null, center, wider.filters);
  }
  function closePanel() {
    const old = selected, origin = compareOrigin.current;
    clearDetails();
    const list = resultArea.current;
    requestAnimationFrame(() => {
      if (origin?.isConnected) origin.focus();
      else if (old) list?.querySelector('[data-station="'+old+'"] button')?.focus();
      else list?.focus();
    });
  }
  const ordered = ranked(chargers, order);
  const mapPick = point => { setPlaceOpen(false); chooseLocation(point); };
  return <main className="wh-discovery">
    <header>
      <Link to="/"><ArrowLeft size={18} aria-hidden="true"/> WattHood</Link>
      <Link to="/bookings">My bookings <ArrowRight size={16} aria-hidden="true"/></Link>
    </header>
    <h1>Find a charger</h1>
    <div className="wh-discovery-workspace">
      <div className="wh-discovery-tools">
        <form ref={formRef} noValidate onSubmit={search} className="wh-discovery-filters">
          {resumed && <div className="wh-search-resume">
            <div role="status">
              <strong>Search settings restored</strong>
              <p>{settingsLabel(current, order)}</p>
              <p>Choose a location for fresh results.</p>
            </div>
            <button type="button" onClick={startFresh}>Start fresh</button>
          </div>}
          <div className="wh-discovery-locationbar">
            <button type="button" className="wh-gps" ref={locationButton} onClick={gps} disabled={locating || busy}>
              <LocateFixed size={20} aria-hidden="true"/>{locating ? "Finding location…" : "Use my location"}
            </button>
            <button type="button" className="wh-place-toggle" aria-label="Search for a place" aria-pressed={placeOpen}
              onClick={() => { if (locating) { cancelLookup(); setLocationLabel(""); } setPlaceOpen(v => !v); }}>
              <Search size={17} aria-hidden="true"/> Place
            </button>
            <button type="button" className="wh-map-toggle" aria-pressed={mapOpen} onClick={() => setMapOpen(v => !v)}>
              <MapIcon size={17} aria-hidden="true"/> {mapOpen ? "Hide map" : "Map"}
            </button>
            <button type="button" className="wh-filter-toggle" aria-expanded={filtersOpen} aria-controls="wh-filter-options" onClick={() => { dismissPlugs(); setFiltersOpen(v => !v); }}>
              <SlidersHorizontal size={16} aria-hidden="true"/> Filters{count ? " ("+count+")" : ""}
            </button>
          </div>
          <div className="wh-ev-tools" onKeyDown={event => {
            if (plugOpen && event.key === "Escape") {
              event.preventDefault();
              dismissPlugs();
              plugTrigger.current?.focus();
            }
          }}>
            <div className="wh-ev-row">
              <button type="button" className="wh-ev-trigger" ref={plugTrigger} aria-expanded={plugOpen}
                aria-controls="wh-ev-picker" onClick={() => setPlugOpen(v => !v)}>
                <CarFront size={18} aria-hidden="true"/> My EV plugs <ChevronDown size={16} aria-hidden="true"/>
              </button>
              {filters.connector && <button className="wh-ev-clear" type="button"
                aria-label={"Clear connector filter, " + CONNECTORS[filters.connector]} onClick={() => pickPlug("")}>
                {CONNECTORS[filters.connector]} <X size={16} aria-hidden="true"/>
              </button>}
            </div>
            <div id="wh-ev-picker" hidden={!plugOpen}>
              {plugOpen && <VehiclePlugPicker selected={filters.connector} choose={pickPlug} dismiss={dismissPlugs}/>}
            </div>
          </div>
          {placeOpen && <PlaceSearch onStart={startLookup}/>}
          <p className="wh-discovery-locationlabel" role="status">{locationLabel || "Use GPS once or pick a search area."}</p>
          <details className="wh-discovery-manual" ref={manual}>
            <summary>Enter coordinates manually</summary>
            <div className="wh-discovery-filtergrid">
              <label>Latitude<input type="number" step="any" min="-90" max="90" value={coords.lat} onChange={e => editCoordinate("lat", e.target.value)}/></label>
              <label>Longitude<input type="number" step="any" min="-180" max="180" value={coords.lng} onChange={e => editCoordinate("lng", e.target.value)}/></label>
            </div>
          </details>
          <div id="wh-filter-options" className="wh-discovery-filtergrid" hidden={!filtersOpen}>
            <div className="wh-radius-options">
              <div className="wh-radius-title">
                <strong>Search radius ({unit})</strong>
                <span>Default {radiusLabel(preferredKm, unit)}</span>
              </div>
              <div role="group" aria-label={"Quick radius in " + (unit === "mi" ? "miles" : "kilometres")}>
                {radiusChoices.map(km => {
                  const label = radiusLabel(km, unit);
                  return <button key={km} type="button" data-radius-km={km}
                    aria-label={label} aria-pressed={Number(filters.radiusKm) === km}
                    onClick={() => changeSearch(chooseRadius(current, km))}>
                    {label.split(" ")[0]}
                  </button>;
                })}
              </div>
              {unit === "mi" && <span>Approximate miles{radius ? " · " + Number(Number(filters.radiusKm).toFixed(3)) + " km search" : ""}</span>}
            </div>
            <label>Radius ({unit})<input className="wh-radius-input" type="number" inputMode="decimal"
              min={unit === "mi" ? "0.6" : "1"} max={unit === "mi" ? "31.1" : "50"}
              step="any" required value={radiusText} onFocus={keepSearch}
              onChange={e => changeSearch(editRadius(current, e.target.value))}/></label>
            <label>Connector<select className="wh-connector-filter" value={filters.connector} onChange={e => field("connector",e.target.value)}><option value="">Any connector</option>{Object.entries(CONNECTORS).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Charging type<select value={filters.chargingType} onChange={e => field("chargingType",e.target.value)}><option value="">Any type</option><option value="ac">AC</option><option value="dc">DC</option></select></label>
            <label>Min. power (kW)<input type="number" inputMode="decimal" min="0.1" max="500" step="any" value={filters.minPowerKW} onChange={e => field("minPowerKW",e.target.value)}/></label>
            <label>Max ₹/kWh<input type="number" inputMode="decimal" min="0.01" max="100" step="0.01" value={filters.maxPrice} onChange={e => field("maxPrice",e.target.value)}/></label>
            <button type="button" className="wh-reset-filters" onClick={resetFilters}>Reset filters</button>
          </div>
          <button className="wh-discovery-primary" type="submit" disabled={busy || locating || (!coords.lat && !coords.lng && !center)}>{busy ? "Searching…" : error && center ? "Try again" : radius ? "Search chargers · " + radius : "Search chargers"}</button>
          {error && <p role="alert" className="wh-discovery-error">{error}</p>}
        </form>
        {mapOpen && <DiscoveryMap center={center} chargers={chargers} selectedId={selected} onSelect={select} onLocation={mapPick}
          onSearchArea={p => { mapPick(p); search(null,p); }} busy={busy}/>}
      </div>
      <section ref={resultArea} tabIndex={-1} className="wh-discovery-results" aria-label="Charger results" aria-busy={busy}>
        <div className="wh-result-header">
          <h2 aria-live="polite">{searched ? `${chargers.length} charger${chargers.length===1?"":"s"} found${chargers.length===50?" (limit)":""}` : "Nearby chargers"}</h2>
          {chargers.length > 1 && <select aria-label="Sort chargers" value={order} onChange={e => setOrder(e.target.value)}>
            <option value="distance">Nearest</option><option value="price">Lowest price</option><option value="power">Most power</option>
          </select>}
        </div>
        {searched && <p className="wh-results-range">Within {radius}{filters.connector && " · " + CONNECTORS[filters.connector]} · Approximate distances</p>}
        {searched && chargers.length > 1 && <div className="wh-compare-tools"
          hidden={Boolean(selected || detailError)}
          onKeyDown={event => {
            if (comparing && event.key === "Escape" && event.target.tagName !== "SELECT") {
              setComparing(false);
              compareToggle.current?.focus();
            }
          }}>
          <button type="button" className="wh-compare-toggle" ref={compareToggle}
            aria-expanded={comparing} aria-controls="wh-comparison" onClick={() => setComparing(v => !v)}>
            <ArrowLeftRight size={17} aria-hidden="true"/>
            {comparing ? "Close comparison" : "Compare chargers"}
          </button>
          <div id="wh-comparison" hidden={!comparing}>
            {comparing && <ChargerCompare listings={ordered} unit={unit} onView={select}/>}
          </div>
        </div>}
        {busy ? <p role="status" className="wh-discovery-empty">Looking for chargers…</p> : !searched ?
          <div className="wh-discovery-empty"><MapPin size={30} aria-hidden="true"/><strong>Where are you charging?</strong>
            <p>Search near you or pick a place. You can compare connectors, power and rates before you book.</p></div>
          : !chargers.length && !detailError ? <div className="wh-discovery-empty">
            <strong>No chargers in this search</strong>
            <p>Try a wider area or remove a filter.</p>
            {wider && <button type="button" onClick={expandRadius}>Search within {radiusLabel(Number(wider.filters.radiusKm), unit)}</button>}
            <button type="button" className="wh-reset-filters" onClick={resetFilters}>Reset filters</button>
          </div> : null}
        {(selected || detailError) && <div ref={panel} tabIndex={-1} className="wh-detail-panel">
          {detailBusy && <p role="status">Loading charger details…</p>}
          {detailError && <><p role="alert">{detailError}</p>
            <button type="button" onClick={() => selected ? select(selected, compareOrigin.current) : search(null)}>Try again</button></>}
          {details && <article className="wh-discovery-details">
            <h3>{details.city} · {details.powerKW} kW {details.chargingType.toUpperCase()}</h3>
            <p>{connectorLabel(details)} · {listingDistance(details.distanceBandKm, unit)}</p>
            <strong>{priceLabel(details.pricePerKWhPaise)}</strong>
            <p>Exact address is private. Availability may change.</p>
            {canBookPlug(details, filters.connector) ?
              <Link to={`/book/${selected}`} onClick={rememberSearch} state={plugHint(filters.connector)}>Check booking availability <ArrowRight size={16} aria-hidden="true"/></Link> :
              <p role="status">This connector cannot be booked online. Choose a supported plug or a different charger.</p>}
          </article>}
          <button type="button" className="wh-back-results" onClick={closePanel}>Back to results</button>
        </div>}
        {ordered.map(c => <div key={c._id} data-station={c._id}>
          <Listing card={c} unit={unit} expanded={selected===c._id} onClick={() => select(c._id)}/>
        </div>)}
        <p className="wh-discovery-note">GPS searches use a rounded location. Charger pins are approximate. Check the final price and slot before booking.</p>
      </section>
    </div>
  </main>;
}
