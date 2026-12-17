import {bookingError} from './bookingReservation.js';
import {requireConsumedAuthorization,validateEvidenceBinding} from './chargingMeterEvidence.js';
import {SESSION_STATUS as S, OCCUPIED_SESSION_STATES,validDate,validReadingWh} from './chargingSession.js';
import {validInterval} from './booking.js';
import {validateHeldSlots} from './bookingSafety.js';
const same=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
export function hasOccupancyIndex(indexes){
  return indexes.some(i=>i.unique===true&&!i.sparse&&JSON.stringify(i.key)===JSON.stringify({chargerId:1})&&JSON.stringify(i.partialFilterExpression)===JSON.stringify({status:{$in:OCCUPIED_SESSION_STATES}}));
}
export function validateStart({charging,booking,host,authorization,reading,evidence,held,now}){
  const fail=()=>{throw bookingError(409,'Charging start prerequisites changed');};
  if(!charging||!booking||!host||charging.status!==S.READY||booking.status!=='confirmed'||!same(charging.bookingId,booking._id)||!same(charging.hostId,host._id)||!validDate(now)||!validDate(charging.checkedInAt)||charging.checkedInAt>now||charging.startedAt!=null||!validInterval(booking.startsAt,booking.endsAt)||now<booking.startsAt||now>=booking.endsAt||!Number.isSafeInteger(charging.revision)||charging.revision<1) fail();
  requireConsumedAuthorization(authorization,charging.revision-1,+now);
  if(!reading||!same(charging.initialReadingId,reading._id)||reading.verificationStatus!=='verified'||reading.source!=='manual'||!same(reading.verifiedBy,charging.driverId)||!validReadingWh(reading.readingWh)||!validDate(reading.recordedAt)||!validDate(reading.verifiedAt)||reading.recordedAt<charging.checkedInAt||+reading.recordedAt<authorization.consumedAt||reading.verifiedAt<reading.recordedAt||reading.verifiedAt>now) fail();
  validateEvidenceBinding(evidence,{...reading,verificationStatus:'pending'},charging,host.userId);
  validateHeldSlots(booking,held);
  return {status:S.IN_PROGRESS,startedAt:now};
}
