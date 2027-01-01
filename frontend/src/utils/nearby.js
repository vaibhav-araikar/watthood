import { CONNECTORS } from "./charger.js";
import { defaultFilters, position, publicPosition } from "./discovery.js";

// Never persist a device fix. Request a neighbourhood search to three decimals.
export function searchPoint(coords) {
  const lat = coords?.latitude, lng = coords?.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !position(lat, lng)) return null;
  return { lat: Number(lat.toFixed(3)), lng: Number(lng.toFixed(3)) };
}

export function filterCount(filters, preferredKm = Number(defaultFilters.radiusKm)) {
  return Object.keys(defaultFilters).filter(k => k === "radiusKm"
    ? Number(filters.radiusKm) !== preferredKm
    : filters[k] !== defaultFilters[k]).length;
}

export function ranked(list, order) {
  // Distance order comes from the server. Do not recompute it from a private pin.
  if (order === "price") return [...list].sort((a,b) => a.pricePerKWhPaise - b.pricePerKWhPaise);
  if (order === "power") return [...list].sort((a,b) => b.powerKW - a.powerKW);
  return list;
}

export function nearbyList(rows) {
  const ids = new Set();
  if (!Array.isArray(rows) || rows.length > 50) throw Error("Invalid results");
  return rows.map(row => {
    const id = row?._id;
    if (typeof id !== "string" || !/^[a-f0-9]{24}$/.test(id) || ids.has(id) || !publicPosition(row) ||
      row.currency !== "INR" || row.availabilityStatus !== "available" ||
      !["ac","dc"].includes(row.chargingType) || typeof row.city !== "string" ||
      !row.city.trim() || row.city.length > 80 || /[\p{N}\p{Cc}\p{Cf}]/u.test(row.city.normalize("NFKC")) ||
      !Number.isFinite(row.powerKW) || row.powerKW < 0.1 || row.powerKW > 500 ||
      !Number.isSafeInteger(row.pricePerKWhPaise) || row.pricePerKWhPaise < 1 || row.pricePerKWhPaise > 10000 ||
      !Number.isInteger(row.distanceBandKm) || row.distanceBandKm < 0 || row.distanceBandKm > 50 ||
      !Array.isArray(row.connectorTypes) || !row.connectorTypes.length || new Set(row.connectorTypes).size !== row.connectorTypes.length ||
      !row.connectorTypes.every(key => typeof key === "string" && Object.hasOwn(CONNECTORS, key))) {
      throw Error("Invalid listing");
    }
    ids.add(id);
    const {lat:latitude, lng:longitude} = publicPosition(row);
    return {
      _id:id, city:row.city, chargingType:row.chargingType, connectorTypes:[...row.connectorTypes],
      currency:row.currency, availabilityStatus:row.availabilityStatus, powerKW:row.powerKW,
      pricePerKWhPaise:row.pricePerKWhPaise, distanceBandKm:row.distanceBandKm,
      approximateLocation:{latitude,longitude},
    };
  });
}

export function requestError(err, offline = false) {
  switch (err?.response?.status) {
    case 429: return "Too many searches. Wait a little before trying again.";
    case 401: return "Your session has ended. Sign in again to search.";
    case 403: return "Check your account verification before searching.";
    default: return offline ? "You’re offline. Reconnect and try again." : "Couldn’t load chargers. Check your connection and try again.";
  }
}

// A browser can leave a permission prompt open beyond the provider's timeout.
export function locateOnce(geo, done, ms = 15000) {
  let finished = false;
  const close = () => { finished = true; clearTimeout(timer); };
  const finish = (point, label) => {
    if (finished) return;
    close();
    done(point, label);
  };
  const fail = error => finish(null, error?.code === 1
    ? "Location permission is off. Choose a place or use the map."
    : "Location unavailable. Choose a place, use the map or enter coordinates.");
  const timer = setTimeout(fail, ms);
  try {
    geo.getCurrentPosition(result => {
      const point = searchPoint(result?.coords);
      if (point) finish(point, "Near your location");
      else fail();
    }, fail, {timeout:10000, maximumAge:0, enableHighAccuracy:false});
  } catch { fail(); }
  return close;
}
