const idPattern=/^[a-f0-9]{24}$/i;
const statuses=['requested','confirmed','rejected','cancelled','expired'];
export function notificationParams(unread=false,cursor=null){
  if(typeof unread!=='boolean'||(cursor!==null&&(typeof cursor!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(cursor))))throw Error('Invalid notification query');
  return {limit:20,...(unread?{unread:'true'}:{}),...(cursor?{cursor}:{})};
}
const dateValid=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
export function parseNotification(row){
  if(!row||typeof row.id!=='string'||!idPattern.test(row.id)||typeof row.bookingId!=='string'||!idPattern.test(row.bookingId)||!statuses.includes(row.bookingStatus)||!['driver','host'].includes(row.audience)||!dateValid(row.createdAt)||(row.readAt!==null&&(!dateValid(row.readAt)||Date.parse(row.readAt)<Date.parse(row.createdAt))))throw Error('Invalid notification');
  return {id:row.id,bookingId:row.bookingId,bookingStatus:row.bookingStatus,audience:row.audience,createdAt:row.createdAt,readAt:row.readAt};
}
export function parseNotificationPage(data){
  if(!Array.isArray(data?.notifications)||data.notifications.length>20||data.nextCursor===undefined)throw Error('Invalid notification page');
  notificationParams(false,data.nextCursor);
  return {notifications:data.notifications.map(parseNotification),nextCursor:data.nextCursor};
}
export function parseCount(data){if(!Number.isSafeInteger(data?.count)||data.count<0)throw Error('Invalid unread count');return data.count;}
export function parseUpdated(data){if(!Number.isSafeInteger(data?.updated)||data.updated<0)throw Error('Invalid update count');return data.updated;}
export function mergeNotifications(previous,next){const map=new Map(previous.map(n=>[n.id,n]));for(const n of next)map.set(n.id,n);return [...map.values()];}
export function notificationText(row){
  const titles={requested:row.audience==='host'?'New booking request':'Booking requested',confirmed:'Booking confirmed',rejected:'Booking rejected',cancelled:'Booking cancelled',expired:'Booking expired'};
  const descriptions={requested:row.audience==='host'?'A driver requested a charging slot.':'Your charging request is awaiting host approval.',confirmed:'The charging reservation was confirmed.',rejected:'The charging request was rejected.',cancelled:'The charging reservation was cancelled.',expired:'The charging request expired before confirmation.'};
  return {title:titles[row.bookingStatus],description:descriptions[row.bookingStatus]};
}
export function notificationLink(row){return idPattern.test(row.bookingId)?(row.audience==='driver'?`/bookings/${row.bookingId}`:row.audience==='host'?`/host/bookings?booking=${row.bookingId}`:null):null;}
export function notificationError(error){return ({401:'Sign in again to view notifications.',403:'Your account cannot access notifications.',404:'Notifications are unavailable or access is not authorized.',429:'Too many requests. Try again later.'})[error?.response?.status]||'Unable to complete this notification request. Please retry.';}
