import { issueChargingChallenge, evaluateChargingChallenge } from './chargingAuthorization.js';
import { bookingError } from './bookingReservation.js';
export const MAX_CHALLENGE_ISSUES = 3;
export function planChallengeIssue(previous, context, key, now) {
  if (previous && (!Number.isSafeInteger(previous.issues) || previous.issues < 1 || previous.issues >= MAX_CHALLENGE_ISSUES || previous.consumedAt !== null || (previous.expiresAt > now && previous.attempts < 5))) throw bookingError(409,'Authorization challenge cannot be reissued');
  const issued = issueChargingChallenge(context,key,now);
  return { token:issued.token, record:{...issued.record,issues:(previous?.issues ?? 0)+1,sessionRevision:context.revision} };
}
export function planChallengeVerification(record,context,key,token,now) {
  if (!record || record.sessionRevision !== context.revision) return {accepted:false,changed:false};
  return evaluateChargingChallenge(record,context,key,token,now);
}
