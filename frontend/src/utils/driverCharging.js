const id=v=>typeof v==='string'&&/^[a-f0-9]{24}$/.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
export const kinds=['initial','intermediate','final'];
const statuses=['awaiting_arrival','checked_in','awaiting_authorization','ready_to_start','in_progress','awaiting_final_verification','completed','cancelled','disputed'];
const allowed=['check_in','issue_authorization','verify_initial','verify_intermediate','verify_final','progress','stop','complete'];
export function parseDriverRecovery(x,bookingId){
 if(!id(bookingId)||x?.role!=='driver'||x.booking?.id!==bookingId||!integer(x.booking.revision)||!Array.isArray(x.actions))throw Error('Invalid charging recovery');
 const s=x.session;
 if(s!==null&&(!id(s?.id)||s.bookingId!==bookingId||!integer(s.revision)||!statuses.includes(s.status)))throw Error('Invalid charging session');
 const terminal=s&&['completed','cancelled','disputed'].includes(s.status);
 const actions=terminal?[]:x.actions.filter(a=>allowed.includes(a)&&(s?a!=='check_in':a==='check_in'));
 const r=x.pendingReading;
 if(r&&(!s||!id(r.id)||!kinds.includes(r.kind)||!integer(r.readingWh)))throw Error('Invalid pending reading');
 return {booking:{id:bookingId,revision:x.booking.revision,status:x.booking.status},session:s?{id:s.id,revision:s.revision,status:s.status,pricePerKWhPaise:s.pricePerKWhPaise,powerKW:s.powerKW,energyConsumedWh:s.energyConsumedWh,electricityCostPaise:s.electricityCostPaise,startedAt:s.startedAt,endedAt:s.endedAt}:null,actions,pendingReading:r?{id:r.id,kind:r.kind,readingWh:r.readingWh}:null,authorization:x.authorization?{state:x.authorization.state,expiresAt:x.authorization.expiresAt}:null};
}
export function evidenceMatches(e,r){return !!r&&e?.readingWh===r.readingWh&&/^[a-f0-9]{64}$/.test(e.digest||'')&&e.blob?.type==='image/png'&&e.blob.size>0&&e.blob.size<=2097152;}
export const kwh=v=>integer(v)?(v/1000).toFixed(3)+' kWh':'—';
export const money=v=>integer(v)?'₹'+(v/100).toFixed(2):'—';
export function chargingError(e){const s=e?.response?.status;return s===404?'Charging is unavailable or this booking is not accessible.':s===409?'Charging state changed or the request was rejected. Refresh before retrying.':s===429?'Too many requests. Please try again later.':'Unable to complete the request. Refresh to recover the latest state.';}
