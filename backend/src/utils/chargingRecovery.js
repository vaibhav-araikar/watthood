// UI hints only. Mutation services remain the authoritative transactional guards.
export const PRESTART_STATES=['awaiting_arrival','checked_in','awaiting_authorization','ready_to_start'];
export function cancellationDecision(status){
 if(status==null||status==='cancelled')return false;
 if(PRESTART_STATES.includes(status))return true;
 throw Object.assign(new Error('Charging session requires operations review'),{status:409});
}
export function recoveryHints({charging,booking,role,eligible,authorization,readings=[],now}){
 const actions=[],result={actions,pendingReading:null,authorization:null};
 if(!charging){if(eligible&&role==='driver')actions.push('check_in');return result;}
 const status=charging.status;
 if(PRESTART_STATES.includes(status)&&(!eligible||booking.status!=='confirmed'))return result;
 if(!PRESTART_STATES.includes(status)&&booking.status!=='in_progress')return result;
 if(status==='checked_in'&&role==='driver'&&!authorization)actions.push('issue_authorization');
 if(status==='awaiting_authorization'){
   const a=authorization;
   if(!a||a.sessionRevision!==charging.revision)return result;
   const consumed=Number.isSafeInteger(a.consumedAt)&&a.consumedAt>=0&&a.consumedAt<=now&&a.consumedAt<a.expiresAt;
   const active=a.consumedAt===null&&a.expiresAt>now&&a.attempts<5;
   const reissue=a.consumedAt===null&&!active&&a.issues<3;
   result.authorization={state:consumed?'consumed':active?'active':reissue?'reissue_available':'blocked',expiresAt:a.expiresAt,issues:a.issues};
   if(active&&role==='host')actions.push('verify_authorization');
   if(reissue&&role==='driver')actions.push('issue_authorization');
   if(!consumed)return result;
 }
 if(status==='ready_to_start'&&role==='host')actions.push('start');
 if(status==='in_progress')actions.push('stop','progress');
 if(status==='awaiting_final_verification'&&charging.finalReadingId){actions.push('complete');return result;}
 const kind={awaiting_authorization:'initial',in_progress:'intermediate',awaiting_final_verification:'final'}[status];
 if(!kind)return result;
 const rows=readings.filter(r=>r.readingType===kind),pending=rows.filter(r=>r.verificationStatus==='pending');
 if(pending.length===1){const r=pending[0];result.pendingReading={id:String(r._id),kind,readingWh:r.readingWh,recordedAt:r.recordedAt};if(role==='driver')actions.push('verify_'+kind);}
 else if(pending.length===0&&role==='host'&&rows.length<({initial:3,intermediate:24,final:3}[kind])&&(kind==='intermediate'||rows.every(r=>r.verificationStatus==='disputed')))actions.push('submit_'+kind);
 return result;
}
