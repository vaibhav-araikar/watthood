import {bookingError} from './bookingReservation.js';
import {validDate,validReadingWh} from './chargingSession.js';
export const MAX_INTERMEDIATE_READINGS=24;
export function calculateProgress(initial,latest,startedAt,now,price){
  if(!validReadingWh(initial)||!validReadingWh(latest)||latest<initial||!validDate(startedAt)||!validDate(now)||now<startedAt||!Number.isSafeInteger(price)||price<1||price>10000) throw bookingError(409,'Invalid charging progress');
  const energyWh=latest-initial;
  const amount=(BigInt(energyWh)*BigInt(price)+500n)/1000n;
  if(amount>BigInt(Number.MAX_SAFE_INTEGER)) throw bookingError(409,'Cost exceeds supported range');
  return {energyWh,electricityCostPaise:Number(amount),durationSeconds:Math.floor((now-startedAt)/1000)};
}
export function validateProgressReading({readingWh,previous,startedAt,now,powerKW}){
  if(!validReadingWh(readingWh)||!validDate(startedAt)||!validDate(now)||now<startedAt||!Number.isFinite(powerKW)||powerKW<=0||powerKW>500||!previous||!validReadingWh(previous.readingWh)||!validDate(previous.recordedAt)||previous.recordedAt>now||readingWh<previous.readingWh) throw bookingError(409,'Invalid intermediate reading');
  // Allow 100 Wh meter resolution and 10% tolerance; this is a plausibility screen, not a measurement.
  const elapsed=now-Math.max(+startedAt,+previous.recordedAt);
  const max=Math.ceil(powerKW*1000*elapsed/3600000*1.1)+100;
  if(elapsed<0||readingWh-previous.readingWh>max) throw bookingError(409,'Reading exceeds plausible consumption');
}
export function validateIntermediateHistory(rows){
  if(!Array.isArray(rows)||rows.length>=MAX_INTERMEDIATE_READINGS||rows.some(r=>r.verificationStatus==='pending')) throw bookingError(409,'Pending reading or submission limit');
}
export function validateIntermediateEvidence(e,r,s,hostUserId){
  const same=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
  if(!e||!r||!s||r.readingType!=='intermediate'||r.verificationStatus!=='pending'||r.source!=='manual'||!same(e._id,r.evidenceId)||!same(e.sessionId,s._id)||!same(r.sessionId,s._id)||!same(e.chargerId,s.chargerId)||!same(r.chargerId,s.chargerId)||!same(e.submittedBy,hostUserId)||!same(r.submittedBy,hostUserId)) throw bookingError(409,'Invalid intermediate evidence binding');
}
