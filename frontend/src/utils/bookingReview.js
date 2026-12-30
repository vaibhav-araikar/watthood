import { compatibleConnectors, dayWindow, indiaDate, intervalFromSlots, SLOT_MS } from "./driverBooking.js";
import { nearbyList } from "./nearby.js";

export const isId = id => typeof id === "string" && /^[a-f0-9]{24}$/.test(id);
export const MIN_LEAD = 15 * 60000;
const DAY = 86400000;
const valid = condition => { if (!condition) throw Error("Invalid response"); };

export function bookingCharger(id, row) {
  valid(isId(id) && row?._id === id);
  // Only keep the public fields used in the review.
  const [data] = nearbyList([{...row, distanceBandKm:0}]);
  const {city, powerKW, pricePerKWhPaise, connectorTypes, chargingType} = data;
  return {city, powerKW, pricePerKWhPaise, connectorTypes, chargingType};
}

export function choices(rows, charger) {
  valid(Array.isArray(rows));
  const seen = new Set();
  const vehicles = rows.map(row => {
    valid(isId(row?.id) && !seen.has(row.id) && Array.isArray(row.connectorTypes));
    seen.add(row.id);
    const name = [row.nickname, [row.manufacturer,row.model].filter(x=>typeof x==="string").join(" ")]
      .find(x=>typeof x === "string" && x.trim()) || "Vehicle";
    return {id:row.id, name, isDefault:row.isDefault === true, plugs:compatibleConnectors(row,charger)};
  });
  const eligible = vehicles.filter(v=>v.plugs.length);
  const preferred = eligible.find(v=>v.isDefault) || (eligible.length === 1 ? eligible[0] : null);
  return {vehicles, initial:preferred?.id || ""};
}

export function days(now = Date.now()) {
  const result = [];
  for (let i = 0; i <= 7; i++) {
    const date = indiaDate(now+i*DAY);
    try { dayWindow(date,now); result.push(date); } catch { /* Partial day outside the window. */ }
  }
  return result;
}
const fmt = new Intl.DateTimeFormat("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",weekday:"short"});
export const dateLabel = day => fmt.format(new Date(day+"T00:00:00+05:30"));
export const durationLabel = count => {
  if (count === 1) return "30 min";
  return Math.floor(count/2)+" hr"+(count%2 ? " 30 min" : "");
};
export function availableCount(slots, start) {
  const index = slots.indexOf(start);
  if (index < 0) return 0;
  let n = 1;
  while(n < 16 && Date.parse(slots[index+n]) === Date.parse(start) + n*SLOT_MS) n++;
  return n;
}
export function estimate(charger, count) {
  valid(Number.isInteger(count) && count > 0 && count <= 16);
  const energyKWh = charger.powerKW * (count*30) / 60;
  return {energyKWh,electricityPaise:Math.round(energyKWh * charger.pricePerKWhPaise)};
}
export const reviewedRate = ch => ({powerKW:ch.powerKW,pricePerKWhPaise:ch.pricePerKWhPaise});
function verifyEstimate(data, source, count) {
  const expected = estimate(source,count);
  valid(data?.currency === "INR" && data.energyKWh === expected.energyKWh &&
    data.electricityPaise === expected.electricityPaise && data.platformFeePaise === null && data.totalPaise === null);
}

export function readSlots(data, range, charger, now = Date.now()) {
  valid(data?.slotMinutes === 30 && data.availabilityIsAdvisory === true &&
    typeof data.bookingEnabled === "boolean" && Array.isArray(data.slots) && data.slots.length <= 48);
  if (data.rate?.powerKW !== charger.powerKW || data.rate?.pricePerKWhPaise !== charger.pricePerKWhPaise)
    throw Object.assign(Error("Reload charger"),{code:"RATE_CHANGED"});
  verifyEstimate(data.estimatePerSlot,charger,1);
  const lo = Date.parse(range.startsAt), hi = Date.parse(range.endsAt);
  let last = -Infinity;
  for (const slot of data.slots) {
    const time = Date.parse(slot);
    valid(Number.isFinite(time) && time % SLOT_MS === 0 && new Date(time).toISOString() === slot &&
      time > last && time >= lo && time+SLOT_MS <= hi);
    last = time;
  }
  return {slots:data.slots.filter(s=>Date.parse(s)>=now+MIN_LEAD), enabled:data.bookingEnabled};
}

export function requestBody({chargerId,charger,vehicle,connector,available,start,count}, key, now = Date.now()) {
  valid(available?.enabled === true && isId(chargerId) && isId(vehicle?.id) &&
    vehicle.plugs.includes(connector) && charger.connectorTypes.includes(connector) &&
    typeof key === "string" && /^[A-Za-z0-9_-]{16,80}$/.test(key));
  const interval = intervalFromSlots(available.slots,start,count);
  valid(Date.parse(interval.startsAt) >= now+MIN_LEAD && Date.parse(interval.endsAt) <= now+7*DAY);
  return Object.freeze({chargerId,vehicleId:vehicle.id,connector,...interval,
    idempotencyKey:key,reviewed:Object.freeze(reviewedRate(charger))});
}

export const statusLabels = Object.freeze({
  requested:"Waiting for host approval", confirmed:"Confirmed by host", expired:"Request expired",
  cancelled:"Booking cancelled", rejected:"Request declined", in_progress:"Charging in progress",
  completed:"Charging complete", no_show:"Marked as a no-show",
});
export function receipt(response, body) {
  valid(isId(response?.id) && typeof response.status === "string" && Object.hasOwn(statusLabels,response.status) &&
    response.startsAt === body.startsAt && response.endsAt === body.endsAt &&
    typeof response.replayed === "boolean" && (response.replayed || response.status === "requested"));
  const count = (Date.parse(body.endsAt)-Date.parse(body.startsAt))/SLOT_MS;
  verifyEstimate(response.estimate,body.reviewed,count);
  return {id:response.id,status:response.status,amount:response.estimate.electricityPaise};
}

// Never infer an unsuccessful write from network loss or an ambiguous conflict.
export function submissionOutcome(error) {
  const status = error?.response?.status;
  if (status === 409 && error.response.data?.code === "SLOT_UNAVAILABLE") return "taken";
  if (status === 412) return "changed";
  if (status === 400) return "recheck";
  if ([401,403,404].includes(status)) return "closed";
  return "unresolved";
}
