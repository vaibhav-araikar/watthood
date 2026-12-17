import {createHash} from 'node:crypto';
import {validReadingWh} from './chargingSession.js';
import {bookingError} from './bookingReservation.js';
export const MAX_EVIDENCE_BYTES=2*1024*1024;
export const MAX_INITIAL_SUBMISSIONS=3;
const png=Buffer.from([137,80,78,71,13,10,26,10]);
export function prepareEvidence(bytes){
  if(!Buffer.isBuffer(bytes)||bytes.length<12||bytes.length>MAX_EVIDENCE_BYTES) throw bookingError(400,'Invalid evidence size');
  const copy=Buffer.from(bytes);
  const mime=copy.subarray(0,8).equals(png)?'image/png':copy[0]===255&&copy[1]===216&&copy[2]===255&&copy.at(-2)===255&&copy.at(-1)===217?'image/jpeg':null;
  if(!mime) throw bookingError(400,'Unsupported evidence format');
  // Signature screening only: bytes remain private and untrusted, not decoded or served by an HTTP route.
  return {bytes:copy,mime,digest:createHash('sha256').update(copy).digest('hex')};
}
export function requireConsumedAuthorization(record,revision,now){
  if(!record||record.sessionRevision!==revision||!Number.isSafeInteger(record.consumedAt)||record.consumedAt<0||record.consumedAt>now||record.consumedAt>=record.expiresAt) throw bookingError(409,'Verified authorization required');
}
export function validateInitialSubmission(readingWh,previous){
  if(!validReadingWh(readingWh)) throw bookingError(400,'Invalid meter reading');
  if(!Array.isArray(previous)||previous.length>=MAX_INITIAL_SUBMISSIONS||previous.some(r=>r.verificationStatus!=='disputed')) throw bookingError(409,'Initial reading already submitted or limit reached');
}
export function validateEvidenceBinding(evidence,reading,session,hostUserId){
  const same=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
  if(!evidence||!reading||!session||!same(evidence._id,reading.evidenceId)||!same(evidence.sessionId,session._id)||!same(reading.sessionId,session._id)||!same(evidence.chargerId,session.chargerId)||!same(reading.chargerId,session.chargerId)||!same(evidence.submittedBy,hostUserId)||!same(reading.submittedBy,hostUserId)||reading.readingType!=='initial'||reading.verificationStatus!=='pending') throw bookingError(409,'Meter evidence binding invalid');
}
