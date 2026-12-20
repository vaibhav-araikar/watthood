export const path = '/api/v1/admin/audit/timeline';
export const pageSize = 8;
export const areas = Object.freeze({
  all:'All areas', access:'Access', accounts:'Accounts', chargers:'Chargers',
  reviews:'Reviews', disputes:'Disputes', analytics:'Analytics'
});
export const windows = Object.freeze({ 1:'Last hour', 24:'Last 24 hours', 168:'Last 7 days' });
const actions = {
  access: { 'admin.login':'Admin signed in', 'admin.logout':'Admin signed out' },
  accounts: { 'host.suspend':'Host suspended', 'host.reactivate':'Host reactivated',
    'user.suspend':'User suspended', 'user.reactivate':'User reactivated' },
  chargers: { 'charger.approve':'Charger approved', 'charger.reject':'Charger rejected',
    'charger.return_to_draft':'Charger returned to draft', 'charger.evidence_view':'Charger evidence viewed',
    'charger.suspend':'Charger suspended', 'charger.reopen':'Charger reopened' },
  reviews: { 'review.inspect':'Review inspected', 'review.publish':'Review published',
    'review.reject':'Review rejected', 'review.remove':'Review removed',
    'review.dismiss':'Report dismissed', 'review.restore':'Review restored' },
  disputes: { 'dispute.claim':'Case claimed', 'dispute.assign':'Case assigned',
    'dispute.investigate':'Investigation opened', 'dispute.resolve':'Case resolved',
    'dispute.inspect':'Case inspected', 'dispute.invite':'Response requested',
    'dispute.evidence_view':'Case evidence viewed' },
  analytics: { 'analytics.overview.read':'Operations report viewed', 'analytics.finance.read':'Finance report viewed' }
};
const time = new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit' });
const day = new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Kolkata',day:'2-digit',month:'short' });
export const clock = iso => time.format(new Date(iso));
export const date = iso => day.format(new Date(iso));
export const validKey = key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key);
const cursorOk = value => typeof value === 'string' && /^[\w-]{1,450}\.[\w-]{43}$/.test(value);
const ref = value => typeof value === 'string' && /^[\w-]{22}$/.test(value);
const count = n => Number.isSafeInteger(n) && n >= 0 && n <= 8000;
function check(ok) {
  if (!ok) throw new Error('Invalid audit data');
}
function instant(value) {
  check(typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value);
  return Date.parse(value);
}
export function queryFor({ area,hours,cursors }) {
  check(typeof area === 'string' && Object.hasOwn(areas,area) && Number.isInteger(hours) &&
    Object.hasOwn(windows,hours) && Array.isArray(cursors) && cursors.length < 1000);
  if (!cursors.length) return { area,hours,limit:pageSize };
  check(cursors.every(cursorOk) && new Set(cursors).size === cursors.length);
  return { cursor:cursors.at(-1) };
}

// Only retain display fields. Continuations must describe the very same snapshot.
export function parsePage(raw, state) {
  queryFor(state);
  check(raw?.success === true && raw.data);
  const { from,until,area,total,items,nextCursor,signals } = raw.data;
  const start = instant(from), end = instant(until);
  const offset = state.cursors.length * pageSize;
  check(area === state.area && end - start === state.hours * 3600000 && count(total));
  check(Array.isArray(items) && (!offset || offset < total) && items.length === Math.min(pageSize,total-offset));
  check(offset + items.length === total ? nextCursor === null :
    cursorOk(nextCursor) && !state.cursors.includes(nextCursor));
  const { sensitiveReads,suspensions,rapidReadActors } = signals;
  check([sensitiveReads,suspensions,rapidReadActors].every(count) && rapidReadActors * 5 <= sensitiveReads);
  check(area !== 'all' || sensitiveReads + suspensions <= total);
  const snapshot = JSON.stringify([until,area,total,sensitiveReads,suspensions,rapidReadActors]);
  if (offset) check(state.snapshot === snapshot);
  const seen = new Set();
  let previous = end;
  const rows = Array.from(items, row => {
    const { event,actor,target,at,action,rapidReadActor } = row;
    const stamp = instant(at);
    check(stamp >= start && stamp <= previous && !seen.has(event));
    previous = stamp;
    seen.add(event);
    check(typeof row.area === 'string' && Object.hasOwn(actions,row.area) &&
      (area === 'all' || area === row.area) && typeof action === 'string' && Object.hasOwn(actions[row.area],action));
    check(ref(event) && ref(actor) && typeof rapidReadActor === 'boolean' && (!rapidReadActor || rapidReadActors > 0));
    check(['access','analytics'].includes(row.area) ? target === null : ref(target));
    return { event,actor,target,at,area:row.area,label:actions[row.area][action],rapidReadActor };
  });
  return { from,until,total,items:rows,sensitiveReads,suspensions,rapidReadActors,nextCursor,snapshot };
}

export function safeMessage(status) {
  if (status === 409 || status === 400) return 'This page has changed or expired. Refresh to start from the latest events.';
  if (status === 429) return 'Too many requests. Wait a minute before trying again.';
  return 'The audit log is unavailable. Check that the local preview is running.';
}

export async function loadAudit(state, key, signal) {
  check(validKey(key));
  const response = await fetch(path, {
    method:'POST', cache:'no-store', redirect:'error', mode:'same-origin', credentials:'omit',
    headers:{ Authorization:'Bearer '+key, 'X-WattHood-Audit':'1','Content-Type':'application/json' },
    body:JSON.stringify(queryFor(state)), signal
  });
  if (response.status !== 200) throw Object.assign(new Error('Audit request failed'),{ status:response.status });
  return parsePage(await response.json(),state);
}
