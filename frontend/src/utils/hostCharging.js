import {parseDriverRecovery} from './driverCharging.js';
const allowedByStatus={awaiting_authorization:['verify_authorization','submit_initial'],ready_to_start:['start'],in_progress:['progress','stop','submit_intermediate'],awaiting_final_verification:['submit_final','complete']};
export function parseHostRecovery(x,bookingId){
 if(x?.role!=='host')throw Error('Host recovery required');
 const common=parseDriverRecovery({...x,role:'driver'},bookingId);
 const allowed=allowedByStatus[common.session?.status]||[];
 const actions=[...new Set(x.actions.filter(a=>allowed.includes(a)))].filter(a=>!a.startsWith('submit_')||!common.pendingReading).filter(a=>a!=='verify_authorization'||common.authorization?.state==='active').filter(a=>a!=='submit_initial'||common.authorization?.state==='consumed');
 return {...common,actions};
}
export function meterWh(input){
 if(typeof input!=='string'||!/^\d{1,13}(?:\.\d{1,3})?$/.test(input.trim()))throw Error('Enter kWh with up to three decimal places');
 const [whole,fraction='']=input.trim().split('.');
 const n=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
 if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Meter value too large');
 return Number(n);
}
export function validMeterFile(file){return !!file&&['image/jpeg','image/png'].includes(file.type)&&Number.isSafeInteger(file.size)&&file.size>0&&file.size<=2*1024*1024;}
export const validHostToken=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value.trim());
export function uploadKind(state){return ['initial','intermediate','final'].find(k=>state?.actions.includes('submit_'+k))||null;}
