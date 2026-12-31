import { sessionSequence, slotTimes } from './sessionHandoff.js';
import { chargingError } from './driverCharging.js';
import { snapshot, withProgress, instruction, matchPhoto, checkResponse } from './chargingView.js';

const success = {
  checkIn:'Check-in recorded.', issue:'Authorization issued.', verifyAuthorization:'Driver authorization verified.',
  submitReading:'Reading sent for driver review.', start:'Session start recorded.',
  stop:'Stop recorded. The host can submit the final reading.', complete:'Session completed.',
};

// Reads can be replaced. An in-flight write keeps its lock when the page is hidden.
export function createChargingFlow({ bookingId, role, request, render, clock = Date.now }) {
  const sequence = sessionSequence();
  let closed = false, hidden = false, current, writing = false, epoch = 0;
  let state = { phase:'loading', notice:'', data:null, error:'' };
  function show(patch) {
    if (closed) return;
    state = { ...state, ...patch };
    render(state);
  }
  function fail(message) {
    show({ phase:'error', error:message, data:null });
  }
  async function refresh(secret = null) {
    if (closed || hidden || writing) return;
    current?.abort();
    const job = current = new AbortController();
    const signal = job.signal;
    show({ phase:'loading', data:null, error:'' });
    try {
      const raw = await request('recovery',bookingId,signal);
      if (signal.aborted) return;
      let data = snapshot(raw,role,bookingId);
      sequence.read(data);
      if (!data.closed) data.slot = slotTimes(raw.booking);
      const s = data.session;
      if (data.actions.includes('progress')) {
        const progress = await request('progress',{sessionId:s.id,revision:s.revision},signal);
        if (signal.aborted) return;
        data = withProgress(data,progress);
      }
      if (secret && data.authorization?.state === 'active' && s?.id === secret.id &&
          s.revision === secret.revision && secret.expiresAt > clock() &&
          secret.expiresAt === data.authorization.expiresAt) data.secret = secret;
      show({ phase:'ready', data });
    } catch (error) {
      if (!signal.aborted) fail(error?.response ? chargingError(error) :
        'Could not verify the latest readings and session status. Refresh to check again.');
    } finally {
      if (current === job) current = null;
    }
  }

  async function run(view, op, input) {
    if (closed || hidden || current || state.phase !== 'ready' || !view || view !== state.data) return;
    let args;
    try { args = instruction(view,op,input,clock()); }
    catch { return fail('This action is no longer available. Refresh to check the session.'); }
    const job = current = new AbortController();
    const at = epoch;
    writing = op !== 'evidence';
    show({ phase:writing ? 'saving' : 'photo', notice:'', error:'' });
    let secret, saved = false;
    try {
      const result = await request(op,args,job.signal);
      if (job.signal.aborted) return;
      if (op === 'evidence') {
        await matchPhoto(result,view.pendingReading);
        if (job.signal.aborted) return;
        const photo = { blob:result.blob, digest:result.digest,
          id:args.readingId, revision:args.revision, loaded:false };
        show({ phase:'ready', data:{ ...view, photo } });
        return;
      }
      checkResponse(op,args,result,view);
      sequence.saved(op,result);
      saved = true;
      if (op === 'issue' && at === epoch) {
        secret = { id:args.sessionId, token:result.token, expiresAt:result.expiresAt, revision:result.revision };
      }
      show({ notice:op === 'verify' ? (input.accepted ? 'Reading verified.' : 'Reading disputed.') : success[op] });
    } catch (error) {
      if (!job.signal.aborted) fail(op === 'evidence' ? 'Unable to verify the photo. Refresh and try again.' :
        error?.response ? chargingError(error) : 'Could not confirm the result. Refresh before trying again.');
    } finally {
      if (current === job) { current = null; writing = false; }
    }
    if (saved && !closed && !hidden) await refresh(secret);
  }

  function photoReady(blob, ok) {
    const data = state.data;
    if (closed || hidden || !data?.photo || data.photo.blob !== blob || state.phase !== 'ready') return;
    if (!ok) return fail('Photo could not be displayed. Refresh to check again.');
    show({ data:{ ...data, photo:{ ...data.photo, loaded:true } } });
  }
  function conceal() {
    if (state.data?.secret) show({ data:{...state.data, secret:null} });
  }
  function suspend() {
    epoch++;
    hidden = true;
    if (!writing) { current?.abort(); current = null; }
    show({ phase:writing ? 'saving' : 'hidden', data:null, notice:'' });
  }
  function resume() {
    hidden = false;
    if (!writing && state.phase !== 'error') return refresh();
  }
  function close() {
    closed = true;
    current?.abort();
    state = { phase:'closed' };
  }
  return { refresh:() => refresh(), run, photoReady, conceal, suspend, resume, close };
}
