import { setTimeout as sleep } from 'node:timers/promises';
import { scanOptions } from './bookingReconciliation.js';

const counters = ['released','held','skipped','failed'];
const integer = (value,min,max) => Number.isSafeInteger(value) && value >= min && value <= max;

function configuration(options) {
  if (!options || Object.getPrototypeOf(options) !== Object.prototype ||
      Reflect.ownKeys(options).some(key => !['batchSize','intervalMs','maxPasses'].includes(key))) {
    throw new TypeError('Invalid recovery options');
  }
  const { batchSize = 10, intervalMs = 5000, maxPasses = 10 } = options;
  if (!integer(batchSize,1,50) || !integer(intervalMs,1000,60000) || !integer(maxPasses,1,100)) {
    throw new RangeError('Invalid recovery limits');
  }
  return { batchSize,intervalMs,maxPasses };
}

function validatePage(page,after,limit) {
  if (!page || !Object.hasOwn(page,'next') ||
      !counters.every(key => integer(page[key],0,limit))) throw new Error('Invalid page');
  const count = counters.reduce((total,key) => total+page[key],0);
  if (count > limit) throw new Error('Invalid page size');
  const next = page.next;
  if (next === null) return;
  if (!next || count !== limit) throw new Error('Incomplete page');
  scanOptions({ limit,after:next });
  if (after && (next.endsAt < after.endsAt ||
      (+next.endsAt === +after.endsAt && String(next._id) <= String(after._id)))) {
    throw new Error('Cursor must advance');
  }
}

// One page at a time. Only the internal loop sees cursors and raw failures.
export function startReconciliationLoop({ scan, enabled, wait = sleep }, options = {}) {
  const { batchSize,intervalMs,maxPasses } = configuration(options);
  if (![scan,enabled,wait].every(fn => typeof fn === 'function')) throw new TypeError('Invalid worker');
  const controller = new AbortController();
  const { signal } = controller;
  const totals = { passes:0,sweeps:0,scanErrors:0,released:0,held:0,skipped:0,failed:0 };
  let phase = 'starting';
  const status = () => Object.freeze({ phase,...totals });
  const finish = reason => { phase = reason; return status(); };
  function allowed() {
    try { return enabled() === true; } catch { return false; }
  }

  async function run() {
    let after = null, consecutiveErrors = 0;
    while (!signal.aborted) {
      if (!allowed()) return finish('disabled');
      phase = 'scanning';
      totals.passes++;
      try {
        const page = await scan({ limit:batchSize,after });
        validatePage(page,after,batchSize);
        for (const key of counters) totals[key] += page[key];
        after = page.next;
        if (after === null) totals.sweeps++;
        consecutiveErrors = 0;
      } catch {
        // Retry from the same cursor. Per-booking failures instead advance the page.
        totals.scanErrors++;
        consecutiveErrors++;
      }
      if (signal.aborted) break;
      if (!allowed()) return finish('disabled');
      if (totals.passes === maxPasses) return finish('limit');
      phase = 'waiting';
      const delay = intervalMs * 2 ** Math.min(3,consecutiveErrors);
      try { await wait(delay,undefined,{ signal }); }
      catch { return finish(signal.aborted ? 'stopped' : 'timer_error'); }
    }
    return finish('stopped');
  }

  const done = Promise.resolve().then(run);
  return Object.freeze({ status,done,stop() { controller.abort(); return done; } });
}
