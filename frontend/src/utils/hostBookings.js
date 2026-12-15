import {historyParams,parseHistoryPage} from './bookingHistory.js';
import {parseDetails,canCancel} from './bookingDetails.js';
const idPattern=/^[a-f0-9]{24}$/i;
export const validBookingId=id=>typeof id==='string'&&idPattern.test(id);
export function hostHistoryParams(status='',cursor=null){return {...historyParams(status,cursor),as:'host'};}
// Only use rows returned by the server's host-scoped history endpoint.
export function parseHostPage(data){
 const page=parseHistoryPage(data);
 return {...page,bookings:data.bookings.map(row=>parseDetails(row,row.id))};
}
export function hostActions(row,now=Date.now()){
 if(!Number.isFinite(now)||!row||!Number.isSafeInteger(row.revision)||row.revision<0||!canCancel(row,now))return [];
 return row.status==='requested'?['accept','reject','cancel']:row.status==='confirmed'?['cancel']:[];
}
export function remainingSeconds(row,now=Date.now()){
 if(row?.status!=='requested'||!Number.isFinite(now))return 0;
 const end=Math.min(Date.parse(row.responseDeadline),Date.parse(row.startsAt));
 return Number.isFinite(end)?Math.max(0,Math.ceil((end-now)/1000)):0;
}
export function hostActionArgs(row,action,now=Date.now()){
 if(!validBookingId(row?.id)||!hostActions(row,now).includes(action))throw Error('Booking action unavailable');
 return {id:row.id,revision:row.revision,action};
}
export function validateActionResult(data,args){
 const expected={accept:'confirmed',reject:'rejected',cancel:'cancelled'}[args.action];
 if(!expected||data?.id!==args.id||data.status!==expected||data.revision!==args.revision+1)throw Error('Unexpected action response');
 return expected;
}
export function hostActionError(error){
 const status=error?.response?.status;
 if(status===409)return 'Booking changed or deadline passed. Refresh before taking another action.';
 if(status===401||status===403||status===404)return 'Booking action unavailable or access not authorized. Refresh before retrying.';
 return 'Action outcome could not be confirmed. Refresh before retrying.';
}
