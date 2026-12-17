import {bookingError} from './bookingReservation.js';
import {validDate,validReadingWh} from './chargingSession.js';
import {validateFinalEvidence,validateFinalValue} from './chargingFinalMeter.js';
import {validateEvidenceBinding} from './chargingMeterEvidence.js';
import {calculateProgress} from './chargingProgress.js';
const same=(a,b)=>a!=null&&b!=null&&String(a)===String(b);
export function completionAmounts({charging,initial,latest,final,initialEvidence,finalEvidence,hostUserId,now}){
  const fail=()=>{throw bookingError(409,'Completion prerequisites invalid');};
  if(!charging||charging.status!=='awaiting_final_verification'||!initial||!latest||!final||!same(charging.initialReadingId,initial._id)||!same(charging.finalReadingId,final._id)||same(initial._id,final._id)||same(initial.evidenceId,final.evidenceId)||same(hostUserId,charging.driverId)||!hostUserId||!validDate(now)||!validDate(charging.startedAt)||!validDate(charging.endedAt)||!validDate(charging.checkedInAt)||charging.checkedInAt>charging.startedAt||charging.startedAt>charging.endedAt||charging.endedAt>now||[charging.energyConsumedWh,charging.electricityCostPaise,charging.platformFeePaise].some(v=>v!=null))fail();
  for(const r of [initial,latest,final]){
    if(r.verificationStatus!=='verified'||r.source!=='manual'||!same(r.sessionId,charging._id)||!same(r.chargerId,charging.chargerId)||!same(r.submittedBy,hostUserId)||!same(r.verifiedBy,charging.driverId)||!validReadingWh(r.readingWh)||!validDate(r.recordedAt)||!validDate(r.verifiedAt)||r.verifiedAt<r.recordedAt||r.verifiedAt>now)fail();
  }
  if(initial.readingType!=='initial'||initial.recordedAt<charging.checkedInAt||initial.verifiedAt>charging.startedAt||(!same(latest._id,initial._id)&&(latest.readingType!=='intermediate'||latest.recordedAt<charging.startedAt||latest.verifiedAt>charging.endedAt))||latest.readingWh<initial.readingWh)fail();
  validateEvidenceBinding(initialEvidence,{...initial,verificationStatus:'pending'},charging,hostUserId);
  validateFinalEvidence(finalEvidence,{...final,verificationStatus:'pending'},charging,hostUserId);
  validateFinalValue(charging,initial,latest,final.readingWh,now);
  const {energyWh,electricityCostPaise,durationSeconds}=calculateProgress(initial.readingWh,final.readingWh,charging.startedAt,charging.endedAt,charging.pricePerKWhPaise);
  return {energyConsumedWh:energyWh,electricityCostPaise,platformFeePaise:null,durationSeconds};
}
