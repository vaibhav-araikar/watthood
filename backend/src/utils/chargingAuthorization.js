import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
const hex = (v,n) => typeof v === 'string' && v.length === n && /^[a-f0-9]+$/.test(v);
const contextOK = c => c && [c.sessionId,c.driverId,c.hostId].every(x=>hex(x,24)) && Number.isSafeInteger(c.revision) && c.revision>=0;
const keyOK = key => Buffer.isBuffer(key) && key.length >= 32;
const digest = (key,context,token,expiresAt) => createHmac('sha256',key).update(JSON.stringify(['charging-start-v1',context.sessionId,context.driverId,context.hostId,context.revision,expiresAt,token])).digest('hex');
// High-entropy token intended for QR/copy workflow; never log or persist plaintext.
export function issueChargingChallenge(context,key,now=Date.now()) {
  if (!contextOK(context)||!keyOK(key)||!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(now+300000)) throw new TypeError('Invalid challenge context');
  const token=randomBytes(32).toString('hex'), expiresAt=now+300000;
  return {token,record:{digest:digest(key,context,token,expiresAt),expiresAt,attempts:0,consumedAt:null}};
}
// Pure decision only: caller must persist attempts/consumption atomically and authenticate the host.
export function evaluateChargingChallenge(record,context,key,token,now=Date.now()) {
  if (!contextOK(context)||!keyOK(key)||!Number.isSafeInteger(now)||now<0||!record||!hex(record.digest,64)||!Number.isSafeInteger(record.expiresAt)||!Number.isSafeInteger(record.attempts)||record.attempts<0||record.attempts>=5||record.consumedAt!==null||now>=record.expiresAt) return {accepted:false,changed:false};
  const accepted=hex(token,64)&&timingSafeEqual(Buffer.from(record.digest,'hex'),Buffer.from(digest(key,context,token,record.expiresAt),'hex'));
  return {accepted,changed:true,record:{...record,attempts:record.attempts+1,consumedAt:accepted?now:null}};
}
