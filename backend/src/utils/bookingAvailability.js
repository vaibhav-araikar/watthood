import { SLOT_MS, MAX_ADVANCE_MS, validRequestWindow, withinOperatingHours } from './booking.js';

const bad = () => Object.assign(new Error('Invalid booking availability query'), {status:400});
export function parseAvailabilityQuery(query, now = new Date()) {
  const keys = ['vehicleId','connector','startsAt','endsAt'];
  if (!query || Object.keys(query).length !== keys.length || keys.some(k => typeof query[k] !== 'string')) throw bad();
  if (!/^[a-f0-9]{24}$/i.test(query.vehicleId) || !['type1','type2','ccs1','ccs2','chademo','gbt_ac','gbt_dc','nacs'].includes(query.connector)) throw bad();
  const parse = value => {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) throw bad();
    const date = new Date(value);
    if (!Number.isFinite(+date) || date.toISOString() !== value) throw bad();
    return date;
  };
  const startsAt = parse(query.startsAt), endsAt = parse(query.endsAt);
  if (+startsAt % SLOT_MS || +endsAt % SLOT_MS || +startsAt < +now + 15*60000 || +endsAt > +now + MAX_ADVANCE_MS || +endsAt <= +startsAt || +endsAt - +startsAt > 48*SLOT_MS) throw bad();
  return {vehicleId:query.vehicleId,connector:query.connector,startsAt,endsAt};
}
export function availableSlots({startsAt,endsAt,configuration,heldSlots,now=new Date()}) {
  const held = new Set(heldSlots.map(slot => +slot.startsAt));
  const result=[];
  for(let time=+startsAt; time<+endsAt; time+=SLOT_MS) {
    const start=new Date(time), end=new Date(time+SLOT_MS);
    if(validRequestWindow(start,end,now) && withinOperatingHours(start,end,configuration) && !held.has(time)) result.push(start.toISOString());
  }
  return result;
}
export function estimateElectricity(powerKW, pricePerKWhPaise, durationMinutes) {
  if(!Number.isFinite(powerKW) || powerKW<0.1 || powerKW>500 || !Number.isSafeInteger(pricePerKWhPaise) || pricePerKWhPaise<1 || pricePerKWhPaise>10000 || !Number.isInteger(durationMinutes) || durationMinutes<30 || durationMinutes>480 || durationMinutes%30) throw bad();
  const energyKWh=powerKW*durationMinutes/60;
  return {energyKWh, electricityPaise:Math.round(energyKWh*pricePerKWhPaise),currency:'INR',platformFeePaise:null,totalPaise:null};
}
