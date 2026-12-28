import {chargingApiEnabled} from './chargingApi.js';

export function localContactEnabled(env,db,remoteAddress) {
  return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remoteAddress) &&
    chargingApiEnabled(env,db) && env.BOOKING_CONTACT_TEST_ENABLED==='true' &&
    env.WATTHOOD_ENV===undefined;
}

// Inputs are server records from one transaction. Never use a role, status,
// phone, peer address or recipient supplied in a command.
export const quickMessages = Object.freeze({
  thanks: 'Thank you for the charging session.',
  unplugged: 'The cable is disconnected.',
  receipt: 'Please check the session receipt.',
  review: 'Please review the final reading.',
  support: 'Let’s use WattHood support for this.',
  goodbye: 'All done. Have a safe journey!'
});
export const frameBytes = 12800; // 400 ms of mono signed 16-bit PCM at 16 kHz
export const limit = 50;
export const fail = (status=404) => { throw Object.assign(new Error('Contact unavailable'),{status}); };
const date = x => x instanceof Date && Number.isFinite(+x);
const key = x => x != null && /^[a-f0-9]{24}$/.test(String(x));
const same = (a,b) => key(a) && key(b) && String(a)===String(b);
const account = x => x?.accountStatus==='active' && date(x.emailVerifiedAt);
const liveRoles = ['driver','pending_host','verified_host'];
const beforeStart = ['awaiting_arrival','checked_in','awaiting_authorization','ready_to_start'];
const uuid = v => typeof v==='string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(v);
export function checkTab(v) { if (!uuid(v)) fail(400); return v; }

export function validateCommand(body) {
  if (!body || typeof body!=='object' || Array.isArray(body) || Object.getPrototypeOf(body)!==Object.prototype) fail(400);
  const keys = Reflect.ownKeys(body);
  const exact = (...names) => keys.length===names.length && names.every(k=>Object.hasOwn(body,k));
  switch (body.action) {
    case 'ring':
      if (exact('action')) return body;
      break;
    case 'accept': case 'decline': case 'hangup':
      if (exact('action','callId') && uuid(body.callId)) return body;
      break;
    case 'confirmEnd':
      if (exact('action','sessionId') && typeof body.sessionId==='string' && key(body.sessionId)) return body;
      break;
    case 'send':
      if (exact('action','sessionId','code','sequence') && typeof body.sessionId==='string' &&
        key(body.sessionId) && Number.isSafeInteger(body.sequence) && body.sequence>=0 &&
        typeof body.code==='string' && Object.hasOwn(quickMessages,body.code)) return body;
      break;
  }
  fail(400);
}

export function contactPolicy({booking:b,charging:s,host,driver,owner,charger,userId,now}) {
  if (!b || !date(now) || !key(b._id) || !key(b.vehicleId) || b.safetyCancelledBy!=null ||
      !account(driver) || !liveRoles.includes(driver.role) || !same(b.driverId,driver._id) ||
      !account(owner) || owner.role!=='verified_host' || same(owner._id,driver._id) ||
      host?.status!=='approved' || !same(host._id,b.hostId) || !same(host.userId,owner._id) ||
      !same(charger?._id,b.chargerId) || !same(charger.hostId,b.hostId) ||
      charger.status!=='approved' || charger.archivedAt!==null || !date(b.startsAt) ||
      !date(b.endsAt) || b.startsAt>=b.endsAt) fail();
  const role = same(userId,driver._id)?'driver':same(userId,owner._id)?'host':null;
  if (!role) fail();
  if (s && (!key(s._id) || !same(s.bookingId,b._id) || !same(s.hostId,b.hostId) ||
      !same(s.driverId,b.driverId) || !same(s.chargerId,b.chargerId) || !same(s.vehicleId,b.vehicleId))) fail();
  const confirmed = b.status==='confirmed' && now<b.endsAt && (s===null ||
    (s && beforeStart.includes(s.status) && s.startedAt==null && s.endedAt==null));
  const started = s && date(s.startedAt) && s.startedAt<=now && key(s.initialReadingId);
  const active = b.status==='in_progress' && started && s.status==='in_progress' && s.endedAt==null;
  const complete = b.status==='completed' && started && s.status==='completed' &&
    date(s.endedAt) && s.startedAt<=s.endedAt && s.endedAt<=now &&
    key(s.finalReadingId) && !same(s.finalReadingId,s.initialReadingId) &&
    date(s.checkedInAt) && s.checkedInAt<=s.startedAt &&
    Number.isSafeInteger(s.electricityCostPaise) && s.electricityCostPaise>=0 &&
    Number.isSafeInteger(s.energyConsumedWh) && s.energyConsumedWh>=0;
  const voice = Boolean((confirmed || active) && charger.confirmsSafeAccess===true &&
    ['available','occupied'].includes(charger.availabilityStatus));
  const history = complete ? s.privateContact : null;
  if (history && (!same(history.driver,driver._id) || !same(history.owner,owner._id) ||
      !same(history.final,s.finalReadingId) || !date(history.end) || +history.end!==+s.endedAt)) fail();
  const confirmedBy = r => history?.[r+'Confirmed']===true;
  const chat = Boolean(complete && confirmedBy('driver') && confirmedBy('host'));
  if(history && (typeof history.driverConfirmed!=='boolean' || typeof history.hostConfirmed!=='boolean' ||
     !Array.isArray(history.messages) || (!chat && history.messages.length))) fail();
  const messages = chat ? history.messages : [];
  if (!Array.isArray(messages) || messages.length>limit || messages.some(m=>!['driver','host'].includes(m?.sender) ||
      typeof m.code!=='string' || !Object.hasOwn(quickMessages,m.code))) fail();
  return {role,voice,complete:Boolean(complete),chat,confirmed:confirmedBy(role),
    sessionId:complete?String(s._id):null,
    messages:messages.map(m=>({sender:m.sender,code:m.code,text:quickMessages[m.code]}))};
}

// Authorize each send and acknowledgement independently, even for an open tab.
export function nextContact(context,body) {
  validateCommand(body);
  const p = contactPolicy(context);
  const s = context.charging;
  if (!p.complete || p.sessionId!==body.sessionId) fail(409);
  const previous = s.privateContact;
  const next = {driver:context.driver._id,owner:context.owner._id,final:s.finalReadingId,end:s.endedAt,
    driverConfirmed:previous?.driverConfirmed===true,hostConfirmed:previous?.hostConfirmed===true,
    messages:(previous?.messages??[]).map(({sender,code})=>({sender,code}))};
  if (body.action==='confirmEnd') {
    if (p.confirmed || next.messages.length) fail(409);
    next[p.role+'Confirmed'] = true;
  } else if (body.action==='send') {
    if (!p.chat || body.sequence!==p.messages.length || p.messages.length>=limit) fail(409);
    next.messages.push({sender:p.role,code:body.code});
  } else fail(400);
  return next;
}
