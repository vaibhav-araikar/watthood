import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startReconciliationLoop } from '../src/utils/reconciliationScheduler.js';
import { startTestReconciliationWorker } from '../src/services/reconciliationWorker.service.js';

const cursor = n => ({ endsAt:new Date(1800000),_id:new mongoose.Types.ObjectId(n.toString(16).padStart(24,'0')) });
const page = (changes = {}) => ({ released:0,held:0,skipped:0,failed:0,next:null,...changes });
const options = { batchSize:1,intervalMs:1000,maxPasses:3 };
const start = (deps = {},config = options) => startReconciliationLoop({
  scan:async () => page(),enabled:() => true,wait:async () => {},...deps
},config);

test('Only permit bounded passes, intervals and page sizes', () => {
  for (const value of [null,[],{batchSize:0},{batchSize:51},{intervalMs:999},{intervalMs:60001},
    {maxPasses:0},{maxPasses:101},{maxPasses:1.1},{maxPasses:'2'},{after:cursor(1)},{now:new Date()},
    {scan:() => {}},{[Symbol('extra')]:1}]) assert.throws(() => start({},value));
  assert.throws(() => start({enabled:null}));
});
test('A disconnected application cannot start the real worker', () => {
  assert.throws(() => startTestReconciliationWorker(),/disabled/);
});
test('Held and failed records advance the cursor, including equal deadlines', async () => {
  const a = cursor(1), b = cursor(2), seen = [];
  const pages = [page({held:1,next:a}),page({failed:1,next:b}),page({released:1}),page({skipped:1})];
  const worker = start({ scan:async input => { seen.push(input); return pages.shift(); } },{...options,maxPasses:4});
  assert.deepEqual(await worker.done,{phase:'limit',passes:4,sweeps:2,scanErrors:0,released:1,held:1,failed:1,skipped:1});
  assert.deepEqual(seen.map(input => input.after),[null,a,b,null]);
  assert.ok(seen.every(input => input.limit === 1));
});
test('Whole-page errors retain the cursor, cap the delay and reset it on recovery', async () => {
  const a = cursor(1), seen = [], delays = [];
  const worker = start({ scan:async ({after}) => {
    seen.push(after);
    if (seen.length === 1) return page({held:1,next:a});
    if (seen.length < 6) throw new Error('private database query');
    return page();
  },wait:async delay => { delays.push(delay); } },{...options,maxPasses:7});
  const result = await worker.done;
  assert.deepEqual(seen,[null,a,a,a,a,a,null]);
  assert.deepEqual(delays,[1000,2000,4000,8000,8000,1000]);
  assert.equal(result.scanErrors,4);
  assert.equal(result.sweeps,2);
  assert.ok(!JSON.stringify(result).includes('private'));
});
test('Reject invalid counts, non-advancing cursors and incomplete pages', async () => {
  const a = cursor(2);
  for (const malformed of [page({held:-1}),page({held:2}),page({held:1,failed:1}),page({held:1,next:a}),
    page({held:1,next:cursor(1)}),page({next:cursor(3)}),page({next:undefined}),page({held:1,next:{}})]) {
    const pages = [page({held:1,next:a}),malformed,page()];
    const seen = [];
    const result = await start({scan:async input => { seen.push(input.after); return pages.shift(); }}).done;
    assert.equal(result.scanErrors,1);
    assert.equal(result.held,1);
    assert.deepEqual(seen,[null,a,a]);
  }
});
test('No timer overlaps a pending scan and stop waits for the active page', async () => {
  const busy = Promise.withResolvers();
  let scans = 0,waits = 0;
  const worker = start({scan:async () => { scans++; return busy.promise; },wait:async () => { waits++; }});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(worker.status().phase,'scanning');
  assert.equal(scans,1);
  assert.equal(waits,0);
  const stopped = worker.stop();
  assert.equal(stopped,worker.stop());
  let finished = false;
  stopped.then(() => { finished = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(finished,false);
  busy.resolve(page({released:1}));
  assert.equal((await stopped).phase,'stopped');
  assert.equal(worker.status().released,1);
  assert.equal(waits,0);
});
test('Stop during sleep cancels the timer without starting another scan', async () => {
  const waiting = Promise.withResolvers();
  const worker = start({wait:(_delay,_arg,{signal}) => new Promise((_resolve,reject) => {
    signal.addEventListener('abort',() => reject(new Error('aborted')),{once:true});
    waiting.resolve();
  })});
  await waiting.promise;
  assert.equal((await worker.stop()).phase,'stopped');
  assert.equal(worker.status().passes,1);
});
test('Immediate shutdown prevents the first scan', async () => {
  const worker = start();
  assert.equal((await worker.stop()).passes,0);
});
test('Deactivation and failed activation checks stop further scheduling', async () => {
  let active = true;
  const worker = start({enabled:() => active,wait:async () => { active = false; }});
  assert.equal((await worker.done).phase,'disabled');
  assert.equal(worker.status().passes,1);
  const denied = await start({enabled:() => { throw new Error('secret'); }}).done;
  assert.equal(denied.passes,0);
  assert.equal(denied.phase,'disabled');
});
test('Timer failure ends the run and status omits private fields and raw errors', async () => {
  const worker = start({scan:async () => page({held:1,next:cursor(1),description:'private'}),
    wait:async () => { throw new Error('private'); }});
  const result = await worker.done;
  assert.equal(result.phase,'timer_error');
  assert.ok(Object.isFrozen(result));
  assert.deepEqual(Object.keys(result).sort(),['failed','held','passes','phase','released','scanErrors','skipped','sweeps']);
});
