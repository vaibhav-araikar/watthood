import { areas, auditEnabled, AuditUnavailable, auditQuery, sourceLimit, auditSources } from './adminAuditTimeline.js';

export const auditPath = '/api/v1/admin/audit/timeline';
export const bodyLimit = 1024;
export const adminLimit = 30;

export function auditHttpEnabled(env, name) {
  return env?.ADMIN_AUDIT_API_TEST_ENABLED === 'true' && auditEnabled(env, name);
}

export function requestStatus(req) {
  if (req.method !== 'POST' || req.originalUrl !== auditPath) return 404;
  const { localAddress, remoteAddress, localPort } = req.socket;
  const h = req.headers;
  const host = '127.0.0.1:' + localPort;
  if (localAddress !== '127.0.0.1' || remoteAddress !== '127.0.0.1' ||
      !Number.isInteger(localPort) || localPort < 1 || localPort > 65535 ||
      h.host !== host || h.origin !== 'http://' + host || h['x-watthood-audit'] !== '1' ||
      (h['sec-fetch-site'] !== undefined && h['sec-fetch-site'] !== 'same-origin') ||
      Object.keys(h).some(k => k === 'forwarded' || k.startsWith('x-forwarded-'))) return 403;
  for (const key of ['host','authorization','origin','content-type','content-length','x-watthood-audit']) {
    if (req.headersDistinct[key]?.length > 1) return 400;
  }
  if (h['content-encoding'] !== undefined ||
      !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h['content-type'] ?? '')) return 415;
  if (h['transfer-encoding'] !== undefined || !/^[1-9][0-9]*$/.test(h['content-length'] ?? '')) return 400;
  return Number(h['content-length']) > bodyLimit ? 413 : 200;
}

export function parseAuditBody(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new AuditUnavailable(400);
  if (bytes.length > bodyLimit) throw new AuditUnavailable(413);
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    // Protocol keys, area names and signed cursors never need JSON escapes.
    if (text.includes('\\')) throw new Error();
    const body = JSON.parse(text);
    if (!body || Object.getPrototypeOf(body) !== Object.prototype) throw new Error();
    const keys = Object.keys(body);
    if ((text.match(/"[^"]*"\s*:/g) ?? []).length !== keys.length) throw new Error();
    if (Object.hasOwn(body, 'cursor')) {
      if (keys.length !== 1 || typeof body.cursor !== 'string' ||
          !/^[A-Za-z0-9_-]{1,450}\.[A-Za-z0-9_-]{43}$/.test(body.cursor)) throw new Error();
    } else {
      // Reuse the timeline's first-page rules. The service authenticates continuations.
      auditQuery(body, [], Date.now());
    }
    return body;
  } catch { throw new AuditUnavailable(400); }
}

const messages = new Map([
  [400,'Invalid audit request'], [401,'Admin authentication required'], [403,'Access denied'],
  [404,'Not found'], [409,'Audit timeline changed or unavailable'], [413,'Request too large'],
  [415,'JSON required'], [429,'Too many requests'], [503,'Audit service unavailable']
]);
export function auditFailure(status) {
  if (!messages.has(status)) status = 503;
  return { status, body: { success: false, message: messages.get(status) } };
}

const actions = {
  access: ['admin.login','admin.logout'],
  accounts: ['host.suspend','host.reactivate','user.suspend','user.reactivate'],
  chargers: ['charger.approve','charger.reject','charger.return_to_draft','charger.evidence_view',
    'charger.suspend','charger.reopen'],
  reviews: ['review.inspect','review.publish','review.reject','review.remove','review.dismiss','review.restore'],
  disputes: ['dispute.claim','dispute.assign','dispute.investigate','dispute.resolve','dispute.inspect',
    'dispute.invite','dispute.evidence_view'],
  analytics: ['analytics.overview.read','analytics.finance.read']
};
function check(ok) { if (!ok) throw new AuditUnavailable(503); }
function timestamp(value) {
  check(typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value);
  return Date.parse(value);
}
function reference(value) {
  check(typeof value === 'string' && /^[A-Za-z0-9_-]{22}$/.test(value));
}
function count(value) {
  check(Number.isSafeInteger(value) && value >= 0 && value <= sourceLimit * Object.keys(auditSources).length);
  return value;
}

// Copy only display fields. Never serialize an internal record or error.
export function auditView(page, binding) {
  const { from, until, area, total, signals, items, nextCursor } = page;
  const start = timestamp(from), end = timestamp(until);
  check(areas.includes(area) && [1,24,168].includes((end - start) / 3600000));
  check(Array.isArray(items) && items.length <= Math.min(50, count(total)));
  check((items.length === 0) === (total === 0));
  if (nextCursor !== null) {
    let query;
    try { query = auditQuery({ cursor: nextCursor }, binding, Date.now()); }
    catch { throw new AuditUnavailable(503); }
    check(query.area === area && query.until === end && query.hours * 3600000 === end - start &&
      query.limit === items.length && query.offset < total);
  }
  const sensitiveReads = count(signals.sensitiveReads), suspensions = count(signals.suspensions);
  const rapidReadActors = count(signals.rapidReadActors);
  check(rapidReadActors * 5 <= sensitiveReads);
  const seen = new Set();
  let previous = end;
  const rows = Array.from(items, row => {
    const { event, at, action, actor, target, rapidReadActor } = row;
    reference(event);
    reference(actor);
    check(!seen.has(event) && typeof rapidReadActor === 'boolean');
    seen.add(event);
    const time = timestamp(at);
    check(time >= start && time <= previous);
    previous = time;
    check(typeof row.area === 'string' && Object.hasOwn(actions,row.area) &&
      actions[row.area].includes(action) && (area === 'all' || row.area === area));
    if (row.area === 'access' || row.area === 'analytics') check(target === null);
    else reference(target);
    return { event, at, area: row.area, action, actor, target, rapidReadActor };
  });
  return { from, until, area, total, signals: { sensitiveReads, suspensions, rapidReadActors }, items: rows, nextCursor };
}
