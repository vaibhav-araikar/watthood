import {parseAvailabilityQuery} from './bookingAvailability.js';
import {validInterval} from './booking.js';
export const bookingError=(status,message)=>Object.assign(new Error(message),{status});
export function parseReservation(body){
  const keys=['chargerId','vehicleId','connector','startsAt','endsAt','idempotencyKey'];
  if(!body || Object.keys(body).length!==keys.length || keys.some(k=>!Object.hasOwn(body,k)||typeof body[k]!=='string') || !/^[a-f0-9]{24}$/i.test(body.chargerId)|| !/^[A-Za-z0-9_-]{16,80}$/.test(body.idempotencyKey)) throw bookingError(400,'Invalid reservation');
  // Parse canonical dates without rejecting a retry just because its original time window elapsed.
  const start=new Date(body.startsAt),end=new Date(body.endsAt);
  if(!validInterval(start,end)||start.toISOString()!==body.startsAt||end.toISOString()!==body.endsAt) throw bookingError(400,'Invalid interval');
  const query=parseAvailabilityQuery({vehicleId:body.vehicleId,connector:body.connector,startsAt:body.startsAt,endsAt:body.endsAt},new Date(+start-15*60000));
  return {...query,chargerId:body.chargerId.toLowerCase(),vehicleId:query.vehicleId.toLowerCase(),idempotencyKey:body.idempotencyKey};
}
export function sameReservation(record,input){
  return ['chargerId','vehicleId','connector'].every(k=>String(record[k])===String(input[k])) && +record.startsAt===+input.startsAt && +record.endsAt===+input.endsAt;
}
export function hasUniqueIndex(indexes,keys,partial=false){
  return indexes.some(i=>i.unique===true && !i.sparse && JSON.stringify(i.key)===JSON.stringify(keys) && (partial ? JSON.stringify(i.partialFilterExpression)===JSON.stringify({idempotencyKey:{$type:'string'}}) : !i.partialFilterExpression));
}
