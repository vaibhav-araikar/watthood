import {bookingError} from './bookingReservation.js';
import {validDate} from './chargingSession.js';
import {validateProgressReading} from './chargingProgress.js';
export const MAX_FINAL_SUBMISSIONS=3;
export function validateStopTime(charging,latest,now){
  if(!validDate(charging?.startedAt)||!validDate(now)||now<charging.startedAt||!validDate(latest?.recordedAt)||latest.recordedAt>now||charging.endedAt!=null||charging.finalReadingId!=null)throw bookingError(409,'Invalid stop chronology');
}
export function validateFinalValue(charging,initial,latest,readingWh,now){
  if(!validDate(charging?.endedAt)||!validDate(now)||charging.endedAt>now||!validDate(charging.startedAt)||charging.endedAt<charging.startedAt)throw bookingError(409,'Invalid final chronology');
  for(const previous of [initial,latest])validateProgressReading({readingWh,previous,startedAt:charging.startedAt,now:charging.endedAt,powerKW:charging.powerKW});
}
export function validateFinalHistory(rows,charging){
  if(charging.finalReadingId!=null||!Array.isArray(rows)||rows.length>=MAX_FINAL_SUBMISSIONS||rows.some(r=>r.verificationStatus!=='disputed'))throw bookingError(409,'Final reading already pending, verified or submission limit reached');
}
export function validateFinalEvidence(e,r,s,hostUserId){
  const same=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
  if(!e||!r||!s||r.readingType!=='final'||r.verificationStatus!=='pending'||r.source!=='manual'||!same(e._id,r.evidenceId)||!same(e.sessionId,s._id)||!same(r.sessionId,s._id)||!same(e.chargerId,s.chargerId)||!same(r.chargerId,s.chargerId)||!same(e.submittedBy,hostUserId)||!same(r.submittedBy,hostUserId)||!validDate(r.recordedAt)||!validDate(s.endedAt)||r.recordedAt<s.endedAt)throw bookingError(409,'Invalid final evidence binding');
}
