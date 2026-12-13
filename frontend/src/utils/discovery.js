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
  if (filters.connector) params.connector = filters.connector;
  if (filters.chargingType) params.chargingType = filters.chargingType;
  if (filters.minPowerKW !== "") {
    const power = Number(filters.minPowerKW);
    if (!Number.isFinite(power) || power < 0.1 || power > 500) throw new Error("Power must be 0.1–500 kW.");
    params.minPowerKW = power;
  }
  if (filters.maxPrice !== "") {
    const price = Number(filters.maxPrice);
    if (!Number.isFinite(price) || price < 0.01 || price > 100) throw new Error("Price must be ₹0.01–100/kWh.");
    params.maxPricePaise = Math.round(price * 100);
  }
  return params;
}
export const publicPosition = charger => position(charger?.approximateLocation?.latitude, charger?.approximateLocation?.longitude);
export const priceLabel = paise => Number.isFinite(paise) ? `₹${(paise / 100).toFixed(2)}/kWh` : "Price unavailable";
