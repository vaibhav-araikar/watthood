import { CONNECTORS } from "./charger.js";
import { compatibleConnectors } from "./driverBooking.js";

// Use booking's explicit connector allowlist, including its exclusion of "other".
const all = { connectorTypes: Object.keys(CONNECTORS) };
const supported = compatibleConnectors(all, all);
const invalid = () => { throw new Error("Invalid vehicle response."); };

// Return connector codes only. Do not cache account rows, names or IDs.
export function vehiclePlugs(rows) {
  if (!Array.isArray(rows)) invalid();
  const ids = new Set(), primary = new Set(), rest = new Set();
  let hasDefault = false;
  for (const row of rows) {
    if (!row || row.archivedAt != null || typeof row.id !== "string" ||
        !/^[a-f0-9]{24}$/.test(row.id) || ids.has(row.id) ||
        (row.isDefault !== undefined && typeof row.isDefault !== "boolean")) invalid();
    ids.add(row.id);
    if (row.isDefault && hasDefault) invalid();
    if (row.isDefault) hasDefault = true;
    const codes = row.connectorTypes;
    if (!Array.isArray(codes) || !codes.length || codes.length > all.connectorTypes.length ||
        new Set(codes).size !== codes.length ||
        !codes.every(k => typeof k === "string" && Object.hasOwn(CONNECTORS, k))) invalid();
    const group = row.isDefault ? primary : rest;
    for (const k of compatibleConnectors(row, all)) group.add(k);
  }
  return {
    empty: rows.length === 0,
    primary: supported.filter(k => primary.has(k)),
    additional: supported.filter(k => rest.has(k) && !primary.has(k)),
  };
}

export function canBookPlug(listing, requested) {
  if (!Array.isArray(listing?.connectorTypes)) return false;
  const matches = compatibleConnectors(listing, all);
  return requested ? matches.includes(requested) : matches.length > 0;
}

export function matchesFilter(listings, requested) {
  if (!requested) return true;
  return typeof requested === "string" && Object.hasOwn(CONNECTORS, requested) &&
    listings.every(row => row.connectorTypes.includes(requested));
}

// One read per deliberate opening. Deferring the start also skips a discarded mount.
export function readVehiclePlugs(load, publish, timeout = 12000) {
  const controller = new AbortController();
  let done = false;
  function close() {
    if (done) return;
    done = true;
    clearTimeout(timer);
    controller.abort();
  }
  const timer = setTimeout(() => {
    if (done) return;
    close();
    publish({status:"timeout"});
  }, timeout);
  queueMicrotask(async () => {
    if (done) return;
    let view;
    try {
      const rows = await load(controller.signal);
      if (done) return;
      view = {status:"ready", ...vehiclePlugs(rows)};
    } catch {
      if (done) return;
      view = {status:"error"};
    }
    done = true;
    clearTimeout(timer);
    publish(view);
  });
  return close;
}

// Only a recognised public plug code may cross the route boundary.
export function plugHint(code) {
  return supported.includes(code) ? { chargerPlug: code } : null;
}

export function requestedPlug(state) {
  return state && typeof state === "object" && !Array.isArray(state) &&
    Object.hasOwn(state, "chargerPlug") && supported.includes(state.chargerPlug)
    ? state.chargerPlug : "";
}

// choices() has just intersected the account vehicles with fresh charger details.
// A previous search never authorises a booking or supplies a vehicle identifier.
export function initialChoice({ vehicles, initial }, hint) {
  const requested = supported.includes(hint) ? hint : "";
  if (!requested) {
    const plugs = vehicles.find(v => v.id === initial)?.plugs;
    return { id: initial, connector: plugs?.length === 1 ? plugs[0] : "" };
  }
  const candidates = vehicles.filter(v => v.plugs.includes(requested));
  const match = candidates.find(v => v.isDefault) || (candidates.length === 1 ? candidates[0] : null);
  return { id: match?.id ?? "", connector: match ? requested : "" };
}
