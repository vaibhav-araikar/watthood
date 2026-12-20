import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { validCaseId } from './disputeIntake.js';

export const sourceLimit = 1000;
export const areas = Object.freeze(['all','access','accounts','chargers','reviews','disputes','analytics']);
export const auditSources = Object.freeze({
  adminAuditLogs: 'adminId action sessionId createdAt targetType targetId',
  reviewEvents: 'actorId actorType action loginId createdAt reviewId',
  reviewInspections: 'actorId loginId createdAt reviewId',
  disputeSteps: 'actorId loginId createdAt caseId action',
  disputeInspections: 'actorId loginId createdAt caseId',
  disputeInvitations: 'actorId loginId createdAt caseId',
  disputeEvidenceAccess: 'actorId loginId createdAt caseId',
  testAnalyticsAccess: 'adminId action sessionId asOf'
});
const adminActions = ['admin.login','admin.logout','user.suspend','user.reactivate','host.suspend','host.reactivate',
  'charger.approve','charger.reject','charger.return_to_draft','charger.evidence_view','charger.suspend','charger.reopen'];
const inspections = new Set(['charger.evidence_view','review.inspect','dispute.inspect','dispute.evidence_view']);
const processKey = randomBytes(32);
const tenMinutes = 600000;
export function auditEnabled(env, dbName) {
  return env?.NODE_ENV === 'test' && env.ADMIN_AUDIT_TEST_ENABLED === 'true' &&
    typeof dbName === 'string' && /^wh_test_audit_[a-f0-9]{20}$/.test(dbName);
}
export class AuditUnavailable extends Error {
  constructor(status) {
    super('Audit timeline unavailable');
    this.status = status;
  }
}
function requireValue(ok, status = 409) {
  if (!ok) throw new AuditUnavailable(status);
}
function digest(...parts) {
  return createHmac('sha256', processKey).update(JSON.stringify(parts)).digest('base64url');
}
function id(value) {
  requireValue(validCaseId(value));
  return String(value).toLowerCase();
}
function reference(db, kind, value) {
  return digest('reference', db, kind, id(value)).slice(0, 22);
}
function options(input) {
  const { area = 'all', hours = 24, limit = 20 } = input;
  requireValue(areas.includes(area) && [1,24,168].includes(hours) &&
    Number.isInteger(limit) && limit >= 1 && limit <= 50, 400);
  return { area, hours, limit };
}

// The cursor carries only display settings, a timestamp, an offset and an opaque snapshot digest.
export function auditQuery(input, binding, now) {
  requireValue(input && Object.getPrototypeOf(input) === Object.prototype, 400);
  const keys = Reflect.ownKeys(input);
  if (!keys.includes('cursor')) {
    requireValue(keys.every(k => ['area','hours','limit'].includes(k) && input[k] !== undefined), 400);
    return { ...options(input), until: now, offset: 0 };
  }
  const { cursor } = input;
  requireValue(keys.length === 1 && typeof cursor === 'string' &&
    /^[A-Za-z0-9_-]{1,450}\.[A-Za-z0-9_-]{43}$/.test(cursor), 400);
  const [payload, tag] = cursor.split('.');
  requireValue(timingSafeEqual(Buffer.from(tag), Buffer.from(digest('cursor', binding, payload))), 400);
  const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  requireValue(decoded.until <= now && now - decoded.until < 15 * 60000);
  return decoded;
}

function normalize(db, source, row) {
  const admin = source === 'adminAuditLogs' || source === 'testAnalyticsAccess';
  const actor = reference(db, 'admin', admin ? row.adminId : row.actorId);
  id(admin ? row.sessionId : row.loginId);
  const at = source === 'testAnalyticsAccess' ? row.asOf : row.createdAt;
  requireValue(at instanceof Date && Number.isFinite(+at));
  let area, action, target = null;
  if (source === 'adminAuditLogs') {
    action = row.action;
    requireValue(adminActions.includes(action));
    area = action.startsWith('admin.') ? 'access' : action.startsWith('charger.') ? 'chargers' : 'accounts';
    if (area === 'access') requireValue(row.targetId == null && row.targetType == null);
    else {
      requireValue(row.targetType === (area === 'chargers' ? 'charger' : 'user'));
      target = reference(db, row.targetType, row.targetId);
    }
  } else if (source === 'testAnalyticsAccess') {
    requireValue(['analytics.overview.read','analytics.finance.read'].includes(row.action));
    area = 'analytics';
    action = row.action;
  } else if (source === 'reviewEvents' || source === 'reviewInspections') {
    area = 'reviews';
    target = reference(db, 'review', row.reviewId);
    if (source === 'reviewEvents') {
      requireValue(row.actorType === 'admin' && ['publish','reject','remove','dismiss','restore'].includes(row.action));
      action = 'review.' + row.action;
    } else action = 'review.inspect';
  } else {
    area = 'disputes';
    target = reference(db, 'case', row.caseId);
    if (source === 'disputeSteps') {
      requireValue(['claim','assign','investigate','resolve'].includes(row.action));
      action = 'dispute.' + row.action;
    } else {
      action = { disputeInspections: 'dispute.inspect', disputeInvitations: 'dispute.invite',
        disputeEvidenceAccess: 'dispute.evidence_view' }[source];
    }
  }
  return { event: reference(db, source, row._id), at: at.toISOString(), area, action, actor, target };
}

// A signal guides manual review. It never changes permissions or suspends an account.
function monitor(rows) {
  const recent = new Map(), flagged = new Set();
  let sensitiveReads = 0, suspensions = 0;
  for (const row of rows) {
    if (row.action.endsWith('.suspend')) suspensions++;
    if (!inspections.has(row.action)) continue;
    sensitiveReads++;
    const times = recent.get(row.actor) ?? [];
    times.push(Date.parse(row.at));
    if (times.length > 5) times.shift();
    if (times.length === 5 && times[0] - times[4] <= tenMinutes) flagged.add(row.actor);
    recent.set(row.actor, times);
  }
  return { sensitiveReads, suspensions, rapidReadActors: flagged.size, flagged };
}

export function auditPage(data, db, binding, query) {
  const from = query.until - query.hours * 3600000;
  const events = [], seen = new Set();
  for (const source of Object.keys(auditSources)) {
    const rows = data[source];
    requireValue(Array.isArray(rows) && rows.length <= sourceLimit);
    for (const raw of rows) {
      if (source === 'reviewEvents' && raw.actorType === 'recipient' && raw.action === 'report') continue;
      const row = normalize(db, source, raw);
      requireValue(!seen.has(row.event));
      seen.add(row.event);
      const time = Date.parse(row.at);
      if (time >= from && time <= query.until) events.push(row);
    }
  }
  events.sort((a,b) => Date.parse(b.at) - Date.parse(a.at) || (a.event < b.event ? -1 : 1));
  const version = digest('snapshot', db, events);
  if (query.offset) requireValue(query.version === version);
  const { flagged, ...signals } = monitor(events);
  const filtered = query.area === 'all' ? events : events.filter(row => row.area === query.area);
  const end = query.offset + query.limit;
  const items = filtered.slice(query.offset, end).map(row => ({
    ...row, rapidReadActor: flagged.has(row.actor)
  }));
  let nextCursor = null;
  if (end < filtered.length) {
    const payload = Buffer.from(JSON.stringify({ ...options(query), until: query.until, offset: end, version })).toString('base64url');
    nextCursor = payload + '.' + digest('cursor', binding, payload);
  }
  return { from: new Date(from).toISOString(), until: new Date(query.until).toISOString(),
    area: query.area, total: filtered.length, signals, items, nextCursor };
}
