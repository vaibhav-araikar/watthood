export const SLOT_MS = 1800000;
const DAY = 86400000;
const supported = ['type1','type2','ccs1','ccs2','chademo','gbt_ac','gbt_dc','nacs'];
export function compatibleConnectors(vehicle, charger) {
  return supported.filter(c => vehicle?.connectorTypes?.includes(c) && charger?.connectorTypes?.includes(c));
}
export function indiaDate(now = Date.now()) { return new Date(now+19800000).toISOString().slice(0,10); }
export function dayWindow(day, now = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw Error('Choose a valid date.');
  const midnight=Date.parse(day+'T00:00:00+05:30');
  if (!Number.isFinite(midnight)||indiaDate(midnight)!==day) throw Error('Choose a valid date.');
  const start=Math.max(midnight,Math.ceil((now+900000)/SLOT_MS)*SLOT_MS);
  const end=Math.min(midnight+DAY,Math.floor((now+7*DAY)/SLOT_MS)*SLOT_MS);
  if(end-start<SLOT_MS) throw Error('No bookable time remains on this date.');
  return {startsAt:new Date(start).toISOString(),endsAt:new Date(end).toISOString()};
}
export function intervalFromSlots(slots,start,count) {
  const a=Date.parse(start);
  if (!Number.isFinite(a)||a%SLOT_MS||!Number.isInteger(count)||count<1||count>16) throw Error('Select a valid charging interval.');
  const available=new Set(slots);
  for(let i=0;i<count;i++) if(!available.has(new Date(a+i*SLOT_MS).toISOString())) throw Error('Choose consecutive available slots.');
  return {startsAt:new Date(a).toISOString(),endsAt:new Date(a+count*SLOT_MS).toISOString()};
}
export function bookingError(error) {
  return ({400:'Invalid or outdated selection. Check availability again.',403:'Your account cannot perform this action.',404:'Booking is unavailable or not enabled in this environment.',409:'Booking conflict. Check your booking history before making another request.',429:'Too many requests. Try again later.'})[error?.response?.status] || 'Request could not be confirmed. Retry the same request if you already submitted it.';
}
export function rupees(paise) { return Number.isSafeInteger(paise)&&paise>=0 ? new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(paise/100) : 'Unavailable'; }
export function timeLabel(value) { return new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit'}).format(new Date(value)); }
