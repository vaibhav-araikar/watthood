import { CONNECTORS } from "./charger.js";

export const defaultFilters = { radiusKm: "10", connector: "", chargingType: "", minPowerKW: "", maxPrice: "" };
export function position(latitude, longitude) {
  if ([latitude, longitude].some(v => (typeof v !== "number" && typeof v !== "string") || String(v).trim() === "")) return null;
  const lat = Number(latitude), lng = Number(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
export function searchParams(center, filters) {
  const p = position(center?.lat, center?.lng);
  if (!p) throw new Error("Select a valid search location.");
  const radius = Number(filters.radiusKm);
  if (!Number.isFinite(radius) || radius < 1 || radius > 50) throw new Error("Radius must be 1–50 km.");
  const params = { lat: p.lat.toFixed(6), lng: p.lng.toFixed(6), radiusKm: radius, limit: 50 };
  if (filters.connector && !Object.hasOwn(CONNECTORS, filters.connector)) throw new Error("Choose a supported connector.");
  if (filters.chargingType && !["ac", "dc"].includes(filters.chargingType)) throw new Error("Choose AC or DC.");
  if (filters.connector) params.connector = filters.connector;
  if (filters.chargingType) params.chargingType = filters.chargingType;
  if (filters.minPowerKW !== "") {
    const power = Number(filters.minPowerKW);
    if (!Number.isFinite(power) || power < 0.1 || power > 500) throw new Error("Power must be 0.1–500 kW.");
    params.minPowerKW = power;
  }
  if (filters.maxPrice !== "") {
    const raw = String(filters.maxPrice);
    if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw)) {
      throw new Error("Use up to two decimal places for the maximum price.");
    }
    const [rupees, fraction = ""] = raw.split(".");
    const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));
    if (!Number.isSafeInteger(paise) || paise < 1 || paise > 10000) throw new Error("Price must be ₹0.01–100/kWh.");
    params.maxPricePaise = paise;
  }
  return params;
}
// A public pin must already be a grid point. Never use a private coordinate as a fallback.
export function publicPosition(charger) {
  const { latitude, longitude } = charger?.approximateLocation ?? {};
  const onGrid = n => Number.isFinite(n) && Number(n.toFixed(2)) === n;
  return onGrid(latitude) && onGrid(longitude) ? position(latitude, longitude) : null;
}

export function sameListing(card, details) {
  const a = publicPosition(card), b = publicPosition(details);
  return Boolean(a && b && a.lat === b.lat && a.lng === b.lng &&
    ["_id", "city", "chargingType", "powerKW", "pricePerKWhPaise", "availabilityStatus", "currency"]
      .every(k => card[k] === details[k]) &&
    Array.isArray(card.connectorTypes) && Array.isArray(details.connectorTypes) &&
    card.connectorTypes.length === details.connectorTypes.length &&
    card.connectorTypes.every(k => details.connectorTypes.includes(k)));
}

export const priceLabel = paise => Number.isFinite(paise) ? `₹${(paise / 100).toFixed(2)}/kWh` : "Price unavailable";
