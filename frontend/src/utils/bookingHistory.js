export const BOOKING_STATUSES = Object.freeze({requested:'Requested',confirmed:'Confirmed',rejected:'Rejected',expired:'Expired',cancelled:'Cancelled',in_progress:'In progress',completed:'Completed',no_show:'No show'});
export function historyParams(status='',cursor=null){
  if(status&&!Object.hasOwn(BOOKING_STATUSES,status)) throw Error('Invalid status');
  if(cursor!==null&&(typeof cursor!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(cursor))) throw Error('Invalid cursor');
  return {as:'driver',limit:20,...(status?{status}:{}),...(cursor?{cursor}:{})};
}
export function parseHistoryPage(data){
  if(!Array.isArray(data?.bookings)||data.bookings.length>20) throw Error('Invalid history response');
  historyParams('',data.nextCursor);
  if(data.nextCursor===undefined) throw Error('Missing cursor');
  const bookings=data.bookings.map(row=>{
    if(!row||! /^[a-f0-9]{24}$/i.test(row.id||'')||!Object.hasOwn(BOOKING_STATUSES,row.status)||!Number.isFinite(Date.parse(row.startsAt))||!Number.isFinite(Date.parse(row.endsAt))||Date.parse(row.endsAt)<=Date.parse(row.startsAt)) throw Error('Invalid booking');
    return {id:row.id,status:row.status,startsAt:row.startsAt,endsAt:row.endsAt,connector:typeof row.connector==='string'?row.connector:'',powerKW:Number.isFinite(row.powerKW)?row.powerKW:null,pricePerKWhPaise:Number.isSafeInteger(row.pricePerKWhPaise)?row.pricePerKWhPaise:null};
  });
  return {bookings,nextCursor:data.nextCursor};
}
export function mergeHistory(previous,next){const rows=new Map(previous.map(row=>[row.id,row]));for(const row of next)rows.set(row.id,row);return [...rows.values()];}
export function historyError(error){return ({401:'Sign in again to view your bookings.',403:'Your account cannot access booking history.',404:'Booking history is unavailable in this environment.',429:'Too many requests. Try again later.'})[error?.response?.status]||'Unable to load bookings. Please retry.';}
export function bookingDate(value){return new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}).format(new Date(value));}
