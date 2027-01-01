import { CONNECTORS } from "./charger.js";
import { priceLabel } from "./discovery.js";
import { listingDistance } from "./discoveryRadius.js";
import { rupees } from "./driverBooking.js";
import { nearbyList } from "./nearby.js";

export const energyExamples = Object.freeze([5, 10, 20, 40]);

// Project only the public fields needed by this view. Distances are server bands.
export function comparisonOptions(rows, unit) {
  return nearbyList(rows).map(row => ({
    id: row._id,
    city: row.city,
    rate: priceLabel(row.pricePerKWhPaise),
    paise: row.pricePerKWhPaise,
    distance: listingDistance(row.distanceBandKm, unit),
    power: row.powerKW + " kW " + row.chargingType.toUpperCase(),
    plugs: row.connectorTypes.map(k => CONNECTORS[k]).join(" · "),
  }));
}

// A pair belongs to a single search. Changing sort order must not swap A and B.
export function changeSide(options, pair, side, id) {
  if ((side !== 0 && side !== 1) || !options.some(row => row.id === id) ||
      pair.includes(id)) return pair;
  return side === 0 ? [id, pair[1]] : [pair[0], id];
}

// Multiply and subtract in integer paise, then format. No booking or time estimate.
export function compareEnergy(options, pair, kWh) {
  if (!energyExamples.includes(kWh) || !Array.isArray(pair) ||
      pair.length !== 2 || pair[0] === pair[1]) return null;
  const sides = pair.map(id => options.find(option => option.id === id));
  if (sides.some(side => !Number.isSafeInteger(side?.paise) ||
      side.paise < 1 || side.paise > 10000)) return null;
  const totals = sides.map(side => side.paise * kWh);
  const delta = totals[0] - totals[1];
  const lower = delta === 0 ? null : delta < 0 ? "A" : "B";
  return {
    sides,
    totals: totals.map(value => rupees(value)),
    lower,
    summary: lower
      ? lower + " costs " + rupees(Math.abs(delta)) + " less for " + kWh + " kWh"
      : "Same electricity cost for " + kWh + " kWh",
  };
}
