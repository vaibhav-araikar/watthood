import {createDefaultNotificationPreferences} from './notificationPreferences.js';
import {parseHistoryQuery,historyCursor} from './bookingHistory.js';
export const MAX_DELIVERY_ATTEMPTS=5;
export function allowsBookingNotification(user, preference){
  const defaults=createDefaultNotificationPreferences();
  return user?.accountStatus==='active' && !!user.emailVerifiedAt &&
    (preference?.channels?.inApp ?? defaults.channels.inApp)===true &&
    (preference?.categories?.bookingUpdates ?? defaults.categories.bookingUpdates)===true;
}
export function failurePlan(attempts,now){
  if(!Number.isSafeInteger(attempts)||attempts<0||attempts>=MAX_DELIVERY_ATTEMPTS)throw new TypeError('Invalid notification attempt');
  const next=attempts+1;
  return {attempts:next,state:next===MAX_DELIVERY_ATTEMPTS?'dead_letter':'pending',nextAttemptAt:next===MAX_DELIVERY_ATTEMPTS?null:new Date(+now+30000*2**attempts)};
}
export function parseNotificationQuery(query){
  if(!query||Object.keys(query).some(k=>!['limit','cursor','unread'].includes(k))|| (query.unread!==undefined&&!['true','false'].includes(query.unread)))throw Object.assign(new Error('Invalid notification query'),{status:400});
  const {limit,after}=parseHistoryQuery({...(query.limit!==undefined?{limit:query.limit}:{}),...(query.cursor!==undefined?{cursor:query.cursor}:{})});
  return {limit,after,unread:query.unread==='true'};
}
export function notificationFilter(query,recipientId){
  if(!recipientId)throw new TypeError('Recipient required');
  return {recipientId,...(query.unread?{readAt:null}:{}),...(query.after?{$or:[{createdAt:{$lt:query.after.createdAt}},{createdAt:query.after.createdAt,_id:{$lt:query.after.id}}]}:{})};
}
export {historyCursor as notificationCursor};
export function publicNotification(row){
  return {id:String(row._id),bookingId:String(row.bookingId),bookingStatus:row.bookingStatus,audience:row.audience,createdAt:row.createdAt,readAt:row.readAt??null};
}
