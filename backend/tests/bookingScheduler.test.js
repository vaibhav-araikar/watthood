import test from 'node:test';
import assert from 'node:assert/strict';
import {startBookingScheduler} from '../src/utils/bookingScheduler.js';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function harness(expire,options={}){
  const timers=new Map(), logs=[];let id=0;
  const scheduler=startBookingScheduler({expire,logger:{info:m=>logs.push(m),error:m=>logs.push(m)},schedule:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},cancel:key=>timers.delete(key),...options});
  return {scheduler,timers,logs,tick(){const [key,t]=timers.entries().next().value;timers.delete(key);t.fn();}};
}
test('Expiration runs on startup and schedules 30 second delay',async()=>{let count=0;const h=harness(async limit=>{assert.equal(limit,50);count++;return {expired:1};});await flush();assert.equal(count,1);assert.equal([...h.timers.values()][0].ms,30000);assert.match(h.logs[0],/1 expired/);await h.scheduler.stop();});
test('Expiration never overlaps a pending pass',async()=>{let finish;const h=harness(()=>new Promise(r=>finish=r));await flush();assert.equal(h.timers.size,0);finish({expired:0});await flush();assert.equal(h.timers.size,1);await h.scheduler.stop();});
test('Expiration repeats after scheduled delay',async()=>{let n=0;const h=harness(async()=>({expired:++n}));await flush();h.tick();await flush();assert.equal(n,2);await h.scheduler.stop();});
test('Expiration failure schedules retry without exposing error details',async()=>{let n=0;const h=harness(async()=>{if(++n===1)throw Error('private');return {expired:0};});await flush();assert.match(h.logs[0],/retry/);assert.ok(!h.logs[0].includes('private'));h.tick();await flush();assert.equal(n,2);await h.scheduler.stop();});
test('Stop cancels pending timer',async()=>{const h=harness(async()=>({expired:0}));await flush();await h.scheduler.stop();assert.equal(h.timers.size,0);await h.scheduler.stop();});
test('Stop waits for active transaction and prevents rescheduling',async()=>{let finish,stopped=false;const h=harness(()=>new Promise(r=>finish=r));await flush();const stop=h.scheduler.stop().then(()=>stopped=true);await flush();assert.equal(stopped,false);finish({expired:0});await stop;assert.equal(h.timers.size,0);});
test('Invalid scheduler bounds rejected',()=>{for(const o of [{intervalMs:0},{batchSize:101},{batchSize:0},{intervalMs:NaN}])assert.throws(()=>harness(async()=>({expired:0}),o),TypeError);});

test('Scheduler rotates cursor and wraps after short batch',async()=>{
  const cursor={responseDeadline:new Date(),id:'000000000000000000000001'},seen=[];
  const h=harness(async(limit,after)=>{seen.push(after);return {expired:0,failed:1,nextCursor:seen.length===1?cursor:null};});
  await flush();h.tick();await flush();h.tick();await flush();assert.deepEqual(seen,[null,cursor,null]);assert.match(h.logs[0],/1 failed/);await h.scheduler.stop();
});
test('Failed query retains cursor for next pass',async()=>{
  const cursor={responseDeadline:new Date(),id:'000000000000000000000001'},seen=[];
  const h=harness(async(limit,after)=>{seen.push(after);if(seen.length===2)throw Error('secret');return {expired:0,nextCursor:cursor};});
  await flush();h.tick();await flush();h.tick();await flush();assert.deepEqual(seen,[null,cursor,cursor]);assert.ok(h.logs.every(m=>!m.includes('secret')));await h.scheduler.stop();
});
