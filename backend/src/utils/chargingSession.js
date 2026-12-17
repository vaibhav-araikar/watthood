import { eligibleForScheduledBooking, compatibleVehicle } from './booking.js';

export const SESSION_STATUS = Object.freeze({
  AWAITING_ARRIVAL:'awaiting_arrival', CHECKED_IN:'checked_in',
  AWAITING_AUTHORIZATION:'awaiting_authorization', READY:'ready_to_start',
  IN_PROGRESS:'in_progress', AWAITING_FINAL:'awaiting_final_verification',
  COMPLETED:'completed', CANCELLED:'cancelled', DISPUTED:'disputed',
});
const S=SESSION_STATUS;
const transitions=Object.freeze({
  [S.AWAITING_ARRIVAL]:[S.CHECKED_IN,S.CANCELLED],
  [S.CHECKED_IN]:[S.AWAITING_AUTHORIZATION,S.CANCELLED],
  [S.AWAITING_AUTHORIZATION]:[S.READY,S.CANCELLED],
  [S.READY]:[S.IN_PROGRESS,S.CANCELLED],
  [S.IN_PROGRESS]:[S.AWAITING_FINAL,S.DISPUTED],
  [S.AWAITING_FINAL]:[S.COMPLETED,S.DISPUTED],
});
// A dispute is deliberately blocked from automatic resolution in this foundation.
export const canTransitionSession=(from,to)=>Object.hasOwn(transitions,from)&&transitions[from].includes(to);
export const OCCUPIED_SESSION_STATES=Object.freeze([S.IN_PROGRESS,S.AWAITING_FINAL,S.DISPUTED]);
export const validDate=value=>value instanceof Date&&Number.isFinite(value.getTime());
const sameId=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
export const validReadingWh=value=>Number.isSafeInteger(value)&&value>=0;
// This is a preflight predicate, not authorization or a transactional occupancy lock.
// Host is the Host document, not the host's User account.
export function eligibleForSessionStart({booking,charger,host,owner,driver,vehicle,now=new Date()}={}) {
  return Boolean(booking?.status==='confirmed'&&validDate(now)&&validDate(booking.startsAt)&&validDate(booking.endsAt)&&
    booking.startsAt<=now&&now<booking.endsAt&&sameId(booking.driverId,driver?._id)&&sameId(booking.hostId,host?._id)&&
    sameId(booking.chargerId,charger?._id)&&sameId(booking.vehicleId,vehicle?._id)&&
    Number.isSafeInteger(booking.pricePerKWhPaise)&&booking.pricePerKWhPaise>=1&&booking.pricePerKWhPaise<=10000&&
    eligibleForScheduledBooking({charger,host,owner,driver})&&compatibleVehicle(vehicle,driver._id,charger,booking.connector));
}
