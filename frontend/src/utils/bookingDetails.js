import {parseHistoryPage} from './bookingHistory.js';
export function parseDetails(data,id){
  const row=parseHistoryPage({bookings:[data],nextCursor:null}).bookings[0];
  if(row.id!==id||!Number.isSafeInteger(data.revision)||data.revision<0||!Number.isFinite(Date.parse(data.responseDeadline)))throw Error('Invalid booking details');
  return {...row,revision:data.revision,responseDeadline:data.responseDeadline};
}
export function canCancel(b,now=Date.now()){
  return Boolean(b&&['requested','confirmed'].includes(b.status)&&now<Date.parse(b.startsAt)&&(b.status!=='requested'||now<Date.parse(b.responseDeadline)));
}
export function canReveal(b,now=Date.now()){
  return Boolean(b&&['confirmed','in_progress'].includes(b.status)&&now>=Date.parse(b.startsAt)-86400000&&now<Date.parse(b.endsAt));
}
export function parseLocation(data){
  const a=data?.address,c=data?.location?.coordinates;
  if(!a||!['addressLine1','city','state'].every(k=>typeof a[k]==='string'&&a[k].trim())||! /^[1-9][0-9]{5}$/.test(a.postalCode||'')||a.country!=='India'||data.location?.type!=='Point'||!Array.isArray(c)||c.length!==2||!c.every(Number.isFinite)||Math.abs(c[0])>180||Math.abs(c[1])>90)throw Error('Invalid location');
  return {address:[a.addressLine1,typeof a.addressLine2==='string'?a.addressLine2:'',a.city,a.state,a.postalCode,a.country].filter(Boolean).join(', '),latitude:c[1],longitude:c[0]};
}
export function detailError(error,operation){
  const status=error?.response?.status;
  if(status===409)return 'Booking changed or action deadline passed. Refresh before trying again.';
  if(status===404)return operation==='location'?'Location unavailable or access not authorized.':'Booking unavailable or access not authorized.';
  if(status===401||status===403)return 'Your account cannot access this action.';
  if(status===429)return 'Too many requests. Try again later.';
  return operation==='cancel'?'Cancellation outcome could not be confirmed. Refresh booking status before retrying.':'Unable to load information. Please retry.';
}
