import { BOOKING_STATUS } from '@watthood/shared';
import { SESSION_STATUS, OCCUPIED_SESSION_STATES, validDate, validReadingWh } from './chargingSession.js';
import { advanceCase } from './disputeLifecycle.js';
import { validCaseId } from './disputeIntake.js';

const dayMs = 86400000;
const indiaOffset = 330 * 60000;
export const rowLimit = 5000;
export const sources = Object.freeze({
  users: 'accountStatus',
  hosts: 'status',
  chargers: 'status availabilityStatus archivedAt',
  bookings: 'createdAt status chargerId',
  chargingSessions: 'bookingId chargerId status endedAt energyConsumedWh initialReadingId finalReadingId',
  meterReadings: 'sessionId chargerId readingType readingWh verificationStatus submittedBy verifiedBy',
  disputes: 'kind reporterId',
  disputeEvents: 'caseId actorId action revision',
  disputeSteps: 'caseId actorId assigneeId action revision previous status outcome'
});

export function analyticsEnabled(env, database) {
  return env?.NODE_ENV === 'test' && env.ADMIN_ANALYTICS_TEST_ENABLED === 'true' &&
    typeof database === 'string' && /^wh_test_analytics_[a-f0-9]{20}$/.test(database);
}

function requireData(condition) {
  if (!condition) throw Object.assign(new Error('Analytics data inconsistent'), { status: 409 });
}
function id(value) {
  requireData(validCaseId(value));
  return String(value).toLowerCase();
}
function index(rows) {
  const result = new Map(rows.map(row => [id(row._id), row]));
  requireData(result.size === rows.length);
  return result;
}
function day(date) {
  requireData(validDate(date));
  return new Date(+date + indiaOffset).toISOString().slice(0, 10);
}
function addEnergy(total, wh) {
  requireData(validReadingWh(wh) && Number.isSafeInteger(total + wh));
  return total + wh;
}

// Replay the stored transitions in revision order. One report can have many steps.
function caseCounts(data) {
  const cases = index(data.disputes);
  const states = new Map();
  for (const event of data.disputeEvents) {
    const key = id(event.caseId);
    const item = cases.get(key);
    requireData(item && !states.has(key) && event.action === 'opened' && event.revision === 1 &&
      id(item.reporterId) === id(event.actorId));
    states.set(key, { status: 'opened', revision: 1 });
  }
  requireData(states.size === cases.size);
  for (const step of [...data.disputeSteps].sort((a,b) => a.revision - b.revision)) {
    const key = id(step.caseId);
    const prior = states.get(key);
    requireData(prior && prior.status === step.previous && step.revision === prior.revision + 1);
    const target = id(step.assigneeId);
    const command = { action: step.action, revision: prior.revision, outcome: step.outcome, assigneeId: target };
    // This validates the shape of historical transitions. No administrator action is executed.
    let next;
    try { next = advanceCase(prior, command, id(step.actorId), true); }
    catch { requireData(false); }
    requireData(next.status === step.status && next.assigneeId === target && next.outcome === (step.outcome ?? null));
    states.set(key, next);
  }
  const counts = { pendingDisputes: 0, pendingReports: 0, resolvedDisputes: 0, resolvedReports: 0 };
  for (const [key, item] of cases) {
    requireData(['dispute', 'report'].includes(item.kind));
    const outcome = states.get(key).status === 'resolved' ? 'resolved' : 'pending';
    counts[outcome + (item.kind === 'report' ? 'Reports' : 'Disputes')]++;
  }
  return counts;
}

function completedEnergy(session, meters) {
  function reading(key, type) {
    const row = meters.get(id(key));
    requireData(row && id(row.sessionId) === id(session._id) && id(row.chargerId) === id(session.chargerId) &&
      row.readingType === type && row.verificationStatus === 'verified' && validReadingWh(row.readingWh) &&
      id(row.submittedBy) !== id(row.verifiedBy));
    return row.readingWh;
  }
  const delta = reading(session.finalReadingId, 'final') - reading(session.initialReadingId, 'initial');
  requireData(validReadingWh(delta) && delta === session.energyConsumedWh);
  return delta;
}

export function buildOperationsSnapshot(data, asOf) {
  requireData(validDate(asOf));
  for (const source of Object.keys(sources)) {
    requireData(Array.isArray(data?.[source]) && data[source].length <= rowLimit);
  }
  const approvalStates = ['draft', 'pending_review', 'approved', 'rejected', 'suspended'];
  for (const user of data.users) {
    requireData(['active', 'deletion_pending', 'suspended'].includes(user.accountStatus));
  }
  for (const host of data.hosts) requireData(approvalStates.includes(host.status));
  const daily = Array.from({ length: 7 }, (_, i) => ({
    date: day(new Date(+asOf - (6 - i) * dayMs)), bookingsCreated: 0, sessionsEndedAndCompleted: 0, energyWh: 0
  }));
  const days = new Map(daily.map(row => [row.date, row]));
  const bookings = index(data.bookings);
  const meters = index(data.meterReadings);
  const counts = Object.fromEntries(Object.values(BOOKING_STATUS).map(key => [key, 0]));
  for (const row of bookings.values()) {
    requireData(typeof row.status === 'string' && Object.hasOwn(counts, row.status) &&
      validDate(row.createdAt) && row.createdAt <= asOf);
    counts[row.status]++;
    const bucket = days.get(day(row.createdAt));
    if (bucket) bucket.bookingsCreated++;
  }
  const charging = { active: 0, occupied: 0, completed: 0, energyWh: 0 };
  const occupied = new Set(), linked = new Set();
  const seenSessions = new Set();
  for (const row of data.chargingSessions) {
    const sessionId = id(row._id);
    requireData(!seenSessions.has(sessionId));
    seenSessions.add(sessionId);
    const key = id(row.bookingId), charger = id(row.chargerId);
    const booking = bookings.get(key);
    requireData(booking && !linked.has(key) && id(booking.chargerId) === charger &&
      Object.values(SESSION_STATUS).includes(row.status));
    linked.add(key);
    if (OCCUPIED_SESSION_STATES.includes(row.status)) {
      requireData(booking.status === BOOKING_STATUS.IN_PROGRESS && !occupied.has(charger));
      occupied.add(charger);
      charging.occupied++;
      if (row.status === SESSION_STATUS.IN_PROGRESS) charging.active++;
    }
    if (row.status !== SESSION_STATUS.COMPLETED) {
      requireData(row.energyConsumedWh == null);
      continue;
    }
    requireData(booking.status === BOOKING_STATUS.COMPLETED && validDate(row.endedAt) &&
      row.endedAt >= booking.createdAt && row.endedAt <= asOf);
    const wh = completedEnergy(row, meters);
    charging.completed++;
    charging.energyWh = addEnergy(charging.energyWh, wh);
    const bucket = days.get(day(row.endedAt));
    if (bucket) {
      bucket.sessionsEndedAndCompleted++;
      bucket.energyWh = addEnergy(bucket.energyWh, wh);
    }
  }
  requireData(charging.completed === counts[BOOKING_STATUS.COMPLETED] &&
    charging.occupied === counts[BOOKING_STATUS.IN_PROGRESS]);

  const chargers = { registered: 0, approved: 0, pending: 0, markedAvailable: 0 };
  for (const row of data.chargers) {
    if (row.archivedAt != null) { requireData(validDate(row.archivedAt)); continue; }
    requireData(approvalStates.includes(row.status) &&
      ['offline', 'available', 'occupied', 'maintenance'].includes(row.availabilityStatus));
    chargers.registered++;
    if (row.status === 'pending_review') chargers.pending++;
    if (row.status === 'approved') {
      chargers.approved++;
      if (row.availabilityStatus === 'available' && !occupied.has(id(row._id))) chargers.markedAvailable++;
    }
  }
  const count = (rows, status) => rows.filter(r => r.status === status).length;
  return {
    asOf: asOf.toISOString(), timeZone: 'Asia/Kolkata',
    users: { registered: data.users.length, active: data.users.filter(r => r.accountStatus === 'active').length },
    hosts: { total: data.hosts.length, approved: count(data.hosts, 'approved'), pending: count(data.hosts, 'pending_review') },
    chargers, bookings: { total: bookings.size, byStatus: counts },
    charging, cases: caseCounts(data), daily
  };
}
