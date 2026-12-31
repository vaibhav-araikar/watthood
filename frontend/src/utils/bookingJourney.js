import { BOOKING_STATUSES, historyParams, parseHistoryPage, mergeHistory, historyError } from './bookingHistory.js';
import { parseDetails, parseLocation, canCancel, canReveal, detailError } from './bookingDetails.js';
import { CONNECTORS } from './charger.js';

const validId = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
export const filterStatus = value =>
  typeof value === 'string' && Object.hasOwn(BOOKING_STATUSES, value) ? value : '';
export const filterSuffix = value => filterStatus(value) ? '?status=' + value : '';

function reservation(row, raw) {
  if (!validId(row.id) || !filterStatus(row.status) ||
      typeof row.startsAt !== 'string' || typeof row.endsAt !== 'string' ||
      (raw.currency !== undefined && raw.currency !== 'INR')) throw Error('Invalid reservation');
  // Only carry fields needed by the card. Never copy a charger/user profile.
  return {
    ...row, chargerRef:validId(raw.chargerId) ? raw.chargerId.slice(-8).toUpperCase() : '',
    connector:Object.hasOwn(CONNECTORS,row.connector) ? row.connector : '',
    powerKW:row.powerKW >= 0.1 && row.powerKW <= 500 ? row.powerKW : null,
    pricePerKWhPaise:row.pricePerKWhPaise > 0 && row.pricePerKWhPaise <= 10000 ? row.pricePerKWhPaise : null,
  };
}
export function driverPage(raw, status) {
  const page = parseHistoryPage(raw);
  const seen = new Set();
  const bookings = page.bookings.map((row,i) => {
    if ((status && row.status !== status) || seen.has(row.id)) throw Error('Inconsistent history');
    seen.add(row.id);
    return reservation(row,raw.bookings[i]);
  });
  if (!bookings.length && page.nextCursor) throw Error('Missing reservations');
  return { bookings, nextCursor:page.nextCursor };
}

export function watchPage(model) {
  let away = false;
  function hide() {
    if (away) return;
    away = true;
    model.hide();
  }
  function resume() {
    if (document.hidden) return hide();
    if (away) { away = false; model.load(); }
  }
  function restore(e) {
    if (e.persisted) hide();
    resume();
  }
  window.addEventListener('pagehide',hide);
  window.addEventListener('pageshow',restore);
  document.addEventListener('visibilitychange',resume);
  if (document.hidden) hide();
  else model.load();
  return () => {
    window.removeEventListener('pagehide',hide);
    window.removeEventListener('pageshow',restore);
    document.removeEventListener('visibilitychange',resume);
    model.close();
  };
}

export function driverHistory({ status, request, render }) {
  let rows = [], cursor = null, job, closed = false, hidden = false;
  const cursors = new Set();
  function clear() {
    job?.abort();
    job = null;
    rows = [];
    cursor = null;
    cursors.clear();
  }
  async function fetchPage(more) {
    if (closed || hidden || job || (more && !cursor)) return;
    if (!more) clear();
    const current = job = new AbortController();
    const signal = current.signal;
    render({ rows, loading:true });
    try {
      const result = await request('history',historyParams(status,cursor),signal);
      if (signal.aborted) return;
      const page = driverPage(result,status);
      if (page.nextCursor && cursors.has(page.nextCursor)) throw Error('Repeated page');
      if (page.nextCursor) cursors.add(page.nextCursor);
      rows = mergeHistory(rows,page.bookings);
      cursor = page.nextCursor;
      render({ rows, more:!!cursor });
    } catch (error) {
      if (signal.aborted) return;
      if ([401,403,404].includes(error?.response?.status)) clear();
      render({ rows, more:!!cursor, error:historyError(error) });
    } finally { if (job === current) job = null; }
  }
  return {
    load() { hidden = false; return fetchPage(false); },
    more:() => fetchPage(true),
    hide() { hidden = true; clear(); render({rows:[],loading:true}); },
    close() { closed = true; clear(); },
  };
}

export function driverReservation({ id, request, render, clock = Date.now }) {
  if (!validId(id)) throw Error('Invalid booking');
  let job, view = {}, closed = false, hidden = false, saving = false, confirmedRevision = null;
  function show(next) {
    view = next;
    if (!closed && !hidden) render(next);
  }
  const ready = row => !hidden && !closed && !job && !!row && row === view.row;
  async function load() {
    if (closed) return;
    hidden = false;
    if (saving) return show({ busy:'cancel' });
    job?.abort();
    const current = job = new AbortController();
    show({ busy:'read' });
    try {
      const raw = await request('bookingDetails',id,current.signal);
      if (current.signal.aborted) return;
      if (typeof raw?.responseDeadline !== 'string') throw Error('Invalid deadline');
      const row = reservation(parseDetails(raw,id),raw);
      if (confirmedRevision !== null && (row.status !== 'cancelled' || row.revision < confirmedRevision)) {
        throw Error('Stale booking after cancellation');
      }
      show({ row });
    } catch (e) {
      if (!current.signal.aborted) show({ error:detailError(e,'bookingDetails') });
    } finally { if (job === current) job = null; }
  }
  async function reveal(row) {
    if (!ready(row) || view.review || !canReveal(row,clock())) return;
    const current = job = new AbortController();
    show({ row, busy:'location' });
    try {
      const raw = await request('location',id,current.signal);
      if (current.signal.aborted) return;
      show(canReveal(row,clock()) ? { row, location:parseLocation(raw) } : { row });
    } catch (e) {
      if (!current.signal.aborted) show({ error:detailError(e,'location') });
    } finally { if (job === current) job = null; }
  }
  async function cancel(row) {
    if (!ready(row) || !view.review) return;
    if (!canCancel(row,clock()) || !Number.isSafeInteger(row.revision+1)) {
      return show({ error:'Cancellation window changed. Refresh to check this booking.' });
    }
    const current = job = new AbortController();
    saving = true;
    show({ busy:'cancel' });
    try {
      const result = await request('cancel',{ id,revision:row.revision },current.signal);
      if (closed) return;
      if (result?.id !== id || result.status !== 'cancelled' || result.revision !== row.revision+1) {
        throw Error('Missing cancellation confirmation');
      }
      // The write already returned the authoritative terminal state. A second
      // read is unnecessary and a failed read must not invite a second write.
      confirmedRevision = result.revision;
      show({ row:{ ...row, status:'cancelled', revision:confirmedRevision }, notice:'Booking cancelled. Your slot has been released.' });
    } catch (e) {
      if (!closed) show({ error:detailError(e,'cancel') });
    } finally {
      saving = false;
      if (job === current) job = null;
    }
  }
  return {
    load, reveal, cancel,
    review(row) { if (ready(row) && canCancel(row,clock())) show({row,review:true}); },
    dismiss(row) { if (ready(row)) show({row}); },
    hide() {
      hidden = true;
      if (!saving) { job?.abort(); job = null; }
      view = {};
      render({ busy:saving ? 'cancel' : 'read' });
    },
    close() { closed = true; job?.abort(); view = {}; },
  };
}
