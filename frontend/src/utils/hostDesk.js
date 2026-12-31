import { historyError, mergeHistory } from './bookingHistory.js';
import {
  hostActionArgs, hostActionError, hostHistoryParams, parseHostPage, validateActionResult, validBookingId,
} from './hostBookings.js';
import { CONNECTORS } from './charger.js';

export function chargerLabel(id) {
  return validBookingId(id) ? 'Charger · ' + id.slice(-8).toUpperCase() : 'Charger unavailable';
}

export function parseDeskPage(data, status) {
  const page = parseHostPage(data);
  const seen = new Set();
  const bookings = page.bookings.map((row, i) => {
    const { chargerId, currency } = data.bookings[i];
    if (!validBookingId(row.id) || !validBookingId(chargerId) || seen.has(row.id) ||
        typeof row.status !== 'string' || (status && row.status !== status) ||
        !Object.hasOwn(CONNECTORS, row.connector) || row.connector === 'other' || !(row.powerKW >= 0.1 && row.powerKW <= 500) ||
        !(row.pricePerKWhPaise > 0 && row.pricePerKWhPaise <= 10000) || currency !== 'INR' ||
        ![row.startsAt, row.endsAt, row.responseDeadline].every(v => typeof v === 'string')) {
      throw Error('Invalid host reservation');
    }
    seen.add(row.id);
    return { ...row, chargerId };
  });
  return { bookings, nextCursor: page.nextCursor };
}

export function orderedRequests(rows, now) {
  const deadline = row => Math.min(Date.parse(row.responseDeadline), Date.parse(row.startsAt));
  return [...rows].sort((a, b) =>
    Number(deadline(a) <= now) - Number(deadline(b) <= now) || deadline(a) - deadline(b));
}

export const decisionText = Object.freeze({
  accept: { label: 'Accept booking', confirm: 'Confirm acceptance', result: 'Booking accepted.',
    detail: 'This reserves the slot for the driver.' },
  reject: { label: 'Reject', confirm: 'Confirm rejection', result: 'Request rejected.',
    detail: 'This declines the request and releases the slot.' },
  cancel: { label: 'Cancel booking', confirm: 'Confirm cancellation', result: 'Booking cancelled.',
    detail: 'This releases the slot. You cannot undo this from the dashboard.' },
});

// One controller per verified session. Only a current read can enable a write.
export function createHostDesk(request, publish, initial = 'requested', clock = Date.now) {
  let state = { status: initial, rows: [], cursor: null, phase: 'loading', error: '', notice: '', review: null };
  let reader, writer, hidden = false, closed = false;
  const cursors = new Set();
  function update(patch) {
    if (closed) return;
    state = { ...state, ...patch };
    publish(state);
  }
  function stopRead() {
    reader?.abort();
    reader = null;
  }
  async function load(status = state.status, more = false, acceptedId = null) {
    if (closed || hidden || writer || (more && (!state.cursor || state.phase !== 'ready'))) return;
    const cursor = more ? state.cursor : null;
    const params = hostHistoryParams(status, cursor);
    stopRead();
    if (!more) cursors.clear();
    const task = reader = new AbortController();
    update({ status, acceptedId:null, phase: more ? 'more' : 'loading', review: null, error: '',
      ...(!more && { rows: [], cursor: null }) });
    try {
      const data = await request('history', params, task.signal);
      if (reader !== task) return;
      const page = parseDeskPage(data, status);
      if (page.nextCursor && cursors.has(page.nextCursor)) throw Error('Repeated cursor');
      if (page.nextCursor) cursors.add(page.nextCursor);
      const rows = more ? mergeHistory(state.rows, page.bookings) : page.bookings;
      update({ rows: status === 'requested' ? orderedRequests(rows, clock()) : rows,
        cursor: page.nextCursor, phase: 'ready', acceptedId });
    } catch (error) {
      if (reader === task) update({ rows: [], cursor: null, phase: 'failed', error: historyError(error) });
    } finally {
      if (reader === task) reader = null;
    }
  }

  function review(id, action) {
    if (closed || hidden || state.phase !== 'ready') return;
    if (!id) return update({ review: null });
    const row = state.rows.find(item => item.id === id);
    try {
      update({ acceptedId:null, review: hostActionArgs(row, action, clock()), notice: '' });
    } catch {
      update({ review: null, phase: 'failed', rows: [], error: 'Booking changed. Refresh before continuing.' });
    }
  }
  async function confirm(intent) {
    if (closed || hidden || writer || !intent || intent !== state.review || state.phase !== 'ready') return;
    const row = state.rows.find(item => item.id === intent.id);
    let args;
    try {
      args = hostActionArgs(row, intent.action, clock());
      if (args.revision !== intent.revision) throw Error();
    } catch {
      update({ review: null, phase: 'failed', rows: [], error: 'Action deadline passed or the booking changed. Refresh first.' });
      return;
    }
    const task = writer = new AbortController();
    update({ phase: 'saving', review: null, notice: '', error: '' });
    try {
      const result = await request('hostAction', args, task.signal);
      if (closed) return;
      validateActionResult(result, args);
      update({ notice: decisionText[args.action].result });
    } catch (error) {
      // Never replay a write, even if the response was lost.
      update({ phase: 'failed', rows: [], cursor: null, error: hostActionError(error) });
      return;
    } finally {
      writer = null;
    }
    // Failure to refresh must never turn a confirmed action into an ambiguous one.
    if (!hidden && !closed) await load(state.status,false,args.action === 'accept' ? args.id : null);
  }
  function suspend() {
    hidden = true;
    stopRead();
    update({ acceptedId:null, phase: writer ? 'saving' : 'hidden', review: null, rows: [], cursor: null });
  }
  function resume() {
    hidden = false;
    if (!writer && state.phase !== 'failed') return load();
  }
  function close() {
    closed = true;
    stopRead();
    writer?.abort();
  }
  return { load, more: () => load(state.status, true), review, confirm, suspend, resume, close };
}

export const chargerViews = Object.freeze({
  all: 'All chargers', approved: 'Approved', pending_review: 'Pending review',
  draft: 'Drafts', rejected: 'Rejected', suspended: 'Suspended',
  available: 'Approved · Available', occupied: 'Approved · Occupied',
  offline: 'Approved · Offline', maintenance: 'Approved · Maintenance',
});

export function filterChargers(items, filter) {
  if (!Object.hasOwn(chargerViews, filter)) throw Error('Invalid charger view');
  if (filter === 'all') return items;
  if (['available','occupied','offline','maintenance'].includes(filter)) {
    return items.filter(c => c.status === 'approved' && c.availabilityStatus === filter);
  }
  return items.filter(c => c.status === filter);
}
