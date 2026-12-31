import { parseDriverRecovery, evidenceMatches } from './driverCharging.js';
import { parseHostRecovery, validHostToken, validMeterFile, meterWh } from './hostCharging.js';

const natural = n => Number.isSafeInteger(n) && n >= 0;
const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const requireMatch = value => { if (!value) throw Error('Charging details changed'); };
const date = value => {
  requireMatch(typeof value === 'string' && Number.isFinite(Date.parse(value)));
  return Date.parse(value);
};
function fixed(value, scale) {
  if (!natural(value)) return '—';
  const number = String(value).padStart(scale + 1, '0');
  return number.slice(0,-scale) + '.' + number.slice(-scale);
}
export const energy = n => natural(n) ? fixed(n,3) + ' kWh' : '—';
export const rupees = n => natural(n) ? '₹' + fixed(n,2) : '—';
export function elapsed(seconds) {
  if (!natural(seconds)) return '—';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return seconds + ' sec';
  return minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + ' hr ' + minutes % 60 + ' min';
}
export function subtotal(wh, rate) {
  requireMatch(natural(wh) && Number.isSafeInteger(rate) && rate >= 1 && rate <= 10000);
  const paise = Number((BigInt(wh) * BigInt(rate) + 500n) / 1000n);
  requireMatch(natural(paise));
  return paise;
}

const ended = 'awaiting_final_verification';
const stages = {
  checked_in: ['issue_authorization'],
  awaiting_authorization: ['issue_authorization','verify_authorization','submit_initial','verify_initial'],
  ready_to_start: ['start'],
  in_progress: ['stop','progress','submit_intermediate','verify_intermediate'],
  [ended]: ['complete','submit_final','verify_final'],
};
export function snapshot(data, role, bookingId) {
  requireMatch(['driver','host'].includes(role));
  const base = (role === 'host' ? parseHostRecovery : parseDriverRecovery)(data,bookingId);
  const { booking, session: s, pendingReading: reading, authorization: auth } = base;
  const status = s?.status;
  const allowed = !s ? ['check_in'] : stages[status] || [];
  const expected = status === 'completed' ? 'completed' :
    ['in_progress',ended,'disputed'].includes(status) ? 'in_progress' : 'confirmed';
  if (!['confirmed','in_progress','completed'].includes(booking.status) || status === 'cancelled') {
    return { booking, session:null, actions:[], closed:true };
  }
  requireMatch(booking.status === expected);
  if (s) {
    subtotal(0, s.pricePerKWhPaise);
    requireMatch(Number.isFinite(s.powerKW) && s.powerKW >= 0.1 && s.powerKW <= 500);
  }
  const stopped = status === ended || status === 'completed';
  const meter = stopped ? data.meter : null;
  let summary = null;
  if (stopped) {
    const seconds = Math.floor((date(s.endedAt) - date(s.startedAt)) / 1000);
    requireMatch(natural(seconds) && natural(meter?.initialWh) && natural(meter.latestWh) &&
      meter.latestWh >= meter.initialWh);
    const final = meter.finalWh !== null;
    requireMatch(!final || (natural(meter.finalWh) && meter.finalWh >= meter.latestWh && !reading));
    const wh = (final ? meter.finalWh : meter.latestWh) - meter.initialWh;
    const cost = subtotal(wh,s.pricePerKWhPaise);
    if (status === 'completed') {
      requireMatch(final && s.energyConsumedWh === wh && s.electricityCostPaise === cost);
    }
    summary = { initial:meter.initialWh, latest:final ? meter.finalWh : meter.latestWh, final, seconds, wh, cost };
  }
  if (reading) {
    const kind = { awaiting_authorization:'initial', in_progress:'intermediate', [ended]:'final' }[status];
    requireMatch(reading.kind === kind && (kind !== 'initial' || auth?.state === 'consumed'));
  }
  const actions = [...new Set(base.actions)].filter(action => {
    if (!allowed.includes(action)) return false;
    if (action === 'issue_authorization') return status === 'checked_in' || auth?.state === 'reissue_available';
    if (action === 'verify_authorization') return auth?.state === 'active' && natural(auth.expiresAt);
    if (action === 'complete') return summary?.final && !reading;
    if (action.startsWith('submit_')) return !reading && !summary?.final;
    if (action.startsWith('verify_')) return !!reading && action === 'verify_' + reading.kind;
    return true;
  });
  return { ...base, actions, summary };
}

export function withProgress(state, progress) {
  const s = state.session;
  const p = progress;
  requireMatch(state.actions.includes('progress') && s?.status === 'in_progress' &&
    p?.id === s.id && p.status === s.status && p.revision === s.revision &&
    p.pricePerKWhPaise === s.pricePerKWhPaise && p.powerKW === s.powerKW &&
    natural(p.initialReadingWh) && natural(p.latestReadingWh) && natural(p.durationSeconds));
  const wh = p.latestReadingWh - p.initialReadingWh;
  const cost = subtotal(wh,s.pricePerKWhPaise);
  requireMatch(p.energyWh === wh && p.electricityCostPaise === cost);
  return { ...state, summary:{ initial:p.initialReadingWh, latest:p.latestReadingWh,
    final:false, seconds:p.durationSeconds, wh, cost } };
}

export function checkReading(state, value) {
  const n = meterWh(value);
  requireMatch(n < Number.MAX_SAFE_INTEGER && (!state.summary || n >= state.summary.latest));
  return n;
}

export async function matchPhoto(result, reading) {
  requireMatch(evidenceMatches(result,reading) && digest(result.digest));
  const bytes = await result.blob.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  requireMatch(Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('') === result.digest);
}

export function instruction(state, op, input = {}, now = Date.now()) {
  const { booking, session:s, pendingReading:r, actions } = state;
  const requireAction = action => requireMatch(actions.includes(action));
  if (op === 'checkIn') {
    requireAction('check_in');
    return { bookingId:booking.id, revision:booking.revision };
  }
  const args = { sessionId:s.id, revision:s.revision };
  if (op === 'issue') requireAction('issue_authorization');
  else if (op === 'verifyAuthorization') {
    requireAction('verify_authorization');
    requireMatch(validHostToken(input.token) && state.authorization.expiresAt > now);
    return { ...args, token:input.token.trim() };
  } else if (op === 'submitReading') {
    requireAction('submit_' + input.kind);
    requireMatch(validMeterFile(input.file));
    return { ...args, kind:input.kind, readingWh:checkReading(state,input.reading), file:input.file };
  } else if (op === 'evidence' || op === 'verify') {
    requireAction('verify_' + r.kind);
    const proof = { ...args, readingId:r.id, kind:r.kind };
    if (op === 'evidence') return proof;
    const p = state.photo;
    requireMatch(p?.loaded && p.id === r.id && p.revision === s.revision && digest(p.digest) &&
      typeof input.accepted === 'boolean');
    return { ...proof, digest:p.digest, accepted:input.accepted };
  } else {
    requireMatch(['start','stop','complete'].includes(op));
    requireAction(op);
  }
  return args;
}

export function checkResponse(op, args, result, state) {
  const revision = args.revision;
  if (op === 'checkIn') {
    requireMatch(validId(result.id) && result.status === 'checked_in' && natural(result.revision));
  } else if (op === 'issue') {
    requireMatch(digest(result.token) && natural(result.expiresAt) && result.revision === revision + 1);
  } else if (op === 'verifyAuthorization') {
    requireMatch(result.authorized === true && result.revision === revision);
  } else if (op === 'submitReading') {
    requireMatch(validId(result.readingId) && digest(result.digest) &&
      result.revision === revision + (args.kind === 'initial' ? 0 : 1));
  } else if (op === 'verify') {
    requireMatch(result.readingId === args.readingId && result.verified === args.accepted &&
      result.revision === revision + (args.kind === 'initial' && !args.accepted ? 0 : 1));
  } else {
    const expected = { start:'in_progress', stop:ended, complete:'completed' }[op];
    requireMatch(expected && result.id === args.sessionId && result.status === expected && result.revision === revision + 1);
    if (op === 'complete') requireMatch(result.energyConsumedWh === state.summary.wh &&
      result.electricityCostPaise === state.summary.cost);
  }
}
