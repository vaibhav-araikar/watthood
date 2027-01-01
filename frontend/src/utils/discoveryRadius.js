import { formatDistance, SUPPORTED_ACCOUNT_PREFERENCES } from "./accountPreferences.js";
import { defaultFilters } from "./discovery.js";

export const radiusChoices = SUPPORTED_ACCOUNT_PREFERENCES.charging.searchRadiusKm;
const kmPerMile = 1.609344;
const inRange = km => Number.isFinite(km) && km >= 1 && km <= 50;

export function radiusLabel(km, unit) {
  if (!inRange(km)) return "";
  return unit === "mi" ? formatDistance(km, unit) : km + " km";
}

export function listingDistance(km, unit) {
  if (km === 0) return "Same approximate area";
  if (!Number.isInteger(km) || !inRange(km)) return "Distance unavailable";
  return "Within ~" + formatDistance(km, unit);
}

// Never derive the API radius from the rounded label of a saved choice.
export function chooseRadius(draft, km) {
  if (!inRange(km)) throw Error("Invalid search radius.");
  return {
    ...draft,
    radiusText: radiusLabel(km, draft.unit).split(" ")[0],
    filters: { ...draft.filters, radiusKm: String(km) },
  };
}

export function savedSearch(preferences) {
  const charging = preferences?.charging;
  const unit = charging?.distanceUnit === "mi" ? "mi" : "km";
  const preferredKm = radiusChoices.includes(charging?.searchRadiusKm)
    ? charging.searchRadiusKm
    : Number(defaultFilters.radiusKm);
  return chooseRadius({ unit, preferredKm, filters: defaultFilters }, preferredKm);
}

export function editRadius(draft, text) {
  const miles = draft.unit === "mi";
  const value = typeof text === "string" && /^\d+(?:\.\d*)?$|^\.\d+$/.test(text) ? Number(text) : NaN;
  let km = value;
  if (miles) {
    // Only the end labels are rounded outside the supported 1 to 50 km range.
    km = value >= 0.6 && value <= 31.1
      ? Math.min(50, Math.max(1, Number((value * kmPerMile).toFixed(6))))
      : NaN;
  }
  return { ...draft, radiusText: text, filters: { ...draft.filters, radiusKm: inRange(km) ? String(km) : "" } };
}

export function widerSearch(draft) {
  const km = Number(draft.filters.radiusKm);
  if (!inRange(km) || km === 50) return null;
  const next = chooseRadius(draft, Math.min(50, Number((km * 2).toFixed(9))));
  // Do not offer a button that appears to repeat the same search.
  if (radiusLabel(km, draft.unit) === radiusLabel(Number(next.filters.radiusKm), draft.unit)) return null;
  return next;
}

export function radiusError(unit) {
  return unit === "mi" ? "Radius must be 0.6–31.1 mi." : "Radius must be 1–50 km.";
}
