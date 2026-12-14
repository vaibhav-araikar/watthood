import { BOOKING_STATUS as S } from '@watthood/shared';
import { canTransition } from './booking.js';
import { bookingError } from './bookingReservation.js';
export function parseLifecycle(id, body) {
  if(typeof id!=='string'||!/^[a-f0-9]{24}$/i.test(id)||!body||Object.keys(body).length!==2||!Object.hasOwn(body,'action')||!Object.hasOwn(body,'revision')||!['accept','reject','cancel'].includes(body.action)||!Number.isSafeInteger(body.revision)||body.revision<0) throw bookingError(400,'Invalid booking action');
  return {id,action:body.action,revision:body.revision};
}
export function planLifecycle(booking, action, actor, now=new Date()) {
  if(!booking||!['driver','host','system'].includes(actor)||!Number.isFinite(+now)) throw bookingError(400,'Invalid lifecycle context');
  if(!(booking.startsAt instanceof Date)||!(booking.responseDeadline instanceof Date)||!Number.isFinite(+booking.startsAt)||!Number.isFinite(+booking.responseDeadline)) throw bookingError(409,'Invalid stored booking dates');
  const target={accept:S.CONFIRMED,reject:S.REJECTED,cancel:S.CANCELLED,expire:S.EXPIRED}[action];
  if(!target||!canTransition(booking.status,target)) throw bookingError(409,'Booking transition unavailable');
  if(action==='expire') {if(actor!=='system'||now<booking.responseDeadline) throw bookingError(409,'Booking not eligible for expiration');}
  else {
    if(actor==='system'||(['accept','reject'].includes(action)&&actor!=='host')) throw bookingError(403,'Booking action not permitted');
    if(now>=booking.startsAt||(booking.status===S.REQUESTED&&now>=booking.responseDeadline)) throw bookingError(409,'Booking action deadline passed');
  }
  return {status:target,releaseSlots:target!==S.CONFIRMED};
}
