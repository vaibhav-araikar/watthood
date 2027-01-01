import { CONNECTORS } from "./charger.js";
import { defaultFilters, searchParams } from "./discovery.js";
import { chooseRadius, editRadius, radiusChoices, radiusLabel } from "./discoveryRadius.js";

const orders = Object.freeze({ distance:"Nearest", price:"Lowest price", power:"Most power" });

export function sameTabClick(event) {
  return event.button === 0 && !event.defaultPrevented && !event.altKey &&
    !event.metaKey && !event.ctrlKey && !event.shiftKey;
}

// Only carry validated search controls. Never copy a query, a router location,
// an account record, public listings, or a device or place coordinate.
export function searchSettings(draft, order) {
  if (!draft || !["km","mi"].includes(draft.unit) || !radiusChoices.includes(draft.preferredKm) ||
      typeof order !== "string" || !Object.hasOwn(orders,order)) return null;

  const {unit, preferredKm, filters, radiusText} = draft;
  if (!filters || typeof radiusText !== "string" ||
      Object.keys(defaultFilters).some(key => !Object.hasOwn(filters,key) || typeof filters[key] !== "string")) return null;

  let checked;
  try {
    // Reuse the API's filter validation with a constant point. No request is made.
    checked = searchParams({lat:0,lng:0}, filters);
  } catch {
    return null;
  }
  const safe = {
    unit, preferredKm,
    filters:{
      radiusKm:String(checked.radiusKm),
      connector:checked.connector ?? "",
      chargingType:checked.chargingType ?? "",
      minPowerKW:checked.minPowerKW === undefined ? "" : String(checked.minPowerKW),
      maxPrice:checked.maxPricePaise === undefined ? "" : (checked.maxPricePaise / 100).toFixed(2),
    },
  };
  // Rounded miles on a quick choice must not change the original km radius.
  // Preserve a typed decimal only when it resolves to exactly the same radius.
  const typed = editRadius(safe, radiusText);
  const restored = typed.filters.radiusKm === safe.filters.radiusKm
    ? {...safe, radiusText: String(Number(radiusText))}
    : chooseRadius(safe, checked.radiusKm);
  return {draft:restored, order};
}

export function settingsLabel({ filters, unit }, order) {
  return [
    radiusLabel(Number(filters.radiusKm), unit),
    filters.connector && CONNECTORS[filters.connector],
    filters.chargingType.toUpperCase(),
    filters.minPowerKW && filters.minPowerKW + " kW minimum",
    filters.maxPrice && "Up to ₹" + filters.maxPrice + "/kWh",
    orders[order],
  ].filter(Boolean).join(" · ");
}
