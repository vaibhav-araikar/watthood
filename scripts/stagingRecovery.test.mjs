import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {gzipSync,gunzipSync} from 'node:zlib';
import {makePacket,newTarget,rehearse} from './stagingRecoveryDrill.mjs';
import {evaluateWindow,planning} from './stagingRecovery.mjs';

function packet(bytes){
  return {bytes,digest:createHash('sha256').update(bytes).digest('hex')};
}
function change(edit){
  const data=JSON.parse(gunzipSync(makePacket().bytes));
  const get=name=>data.collections.find(c=>c.name===name);
  edit(data,get);
  return packet(gzipSync(JSON.stringify(data)));
}
function rejected(input,cut=null){
  const target=newTarget();
  assert.throws(()=>target.restore(input,cut),/^Error: Synthetic recovery rejected$/);
  assert.equal(target.state,'quarantined');
  assert.equal(target.summary,null);
  assert.throws(()=>target.restore(makePacket()),/rejected/);
}

test('full rehearsal checks pinned catalog and keeps disputed capacity occupied',()=>{
  assert.deepEqual(rehearse(),{collections:23,secondary:52,rows:8,heldSlots:2,
    externalEvidence:'unverified',outbox:'held',workers:'off',release:'HOLD'});
});
test('single-use target refuses a second restore and preserves verified result',()=>{
  const t=newTarget();
  assert.equal(t.state,'empty');
  const result=t.restore(makePacket());
  assert.equal(t.state,'verified-synthetic');
  assert.ok(Object.isFrozen(result));
  assert.throws(()=>t.restore(makePacket()),/rejected/);
  assert.equal(t.summary,result);
});
test('changed compressed bytes fail the original digest',()=>{
  const p=makePacket();
  p.bytes[12]^=1;
  rejected(p);
});
test('missing or mismatched digest prevents decoding',()=>{
  rejected({bytes:makePacket().bytes});
  rejected({...makePacket(),digest:'0'.repeat(64)});
});
test('truncated and invalid gzip data fail even with fresh checksums',()=>{
  rejected(packet(makePacket().bytes.subarray(0,-6)));
  rejected(packet(Buffer.from('sample')));
});
test('bounded input and bounded expanded output',()=>{
  rejected(packet(Buffer.alloc(65537)));
  rejected(packet(gzipSync(Buffer.alloc(65537))));
});
test('duplicate JSON keys and unfamiliar format rejected',()=>{
  const serialized=gunzipSync(makePacket().bytes).toString('utf8');
  rejected(packet(gzipSync('{"format":"duplicate",'+serialized.slice(1))));
  rejected(change(d=>{d.format='other';}));
});
test('foreign and missing collections fail even with a fresh checksum',()=>{
  rejected(change(d=>{d.collections.pop();}));
  rejected(change(d=>{d.collections[0].name='other';}));
});
test('duplicate collection cannot substitute for a missing one',()=>{
  rejected(change(d=>{d.collections[0]=d.collections[1];}));
});
test('index plan requires the primary and every planned secondary',()=>{
  rejected(change((d,get)=>get('users').indexes.shift()));
  rejected(change((d,get)=>get('users').indexes.pop()));
  rejected(change((d,get)=>get('users').indexes.push({key:{extra:1}})));
});
test('held capacity compound index preserves key order and uniqueness',()=>{
  rejected(change((d,get)=>{get('bookingSlots').indexes[1].key={startsAt:1,chargerId:1};}));
  rejected(change((d,get)=>{get('bookingSlots').indexes[1].unique=false;}));
});
test('expiry and partial index filters survive the round trip',()=>{
  rejected(change((d,get)=>{get('otpChallenges').indexes[2].expireAfterSeconds=60;}));
  rejected(change((d,get)=>{delete get('chargingSessions').indexes[2].partialFilterExpression;}));
});
test('interruptions never publish partial results and allow only a fresh attempt',()=>{
  const p=makePacket();
  for(const n of [1,3,22,23])rejected(p,n);
  assert.equal(newTarget().restore(p).collections,23);
});
test('missing or duplicate held slots rejected',()=>{
  rejected(change((d,get)=>get('bookingSlots').rows.pop()));
  rejected(change((d,get)=>{get('bookingSlots').rows[1].startsAt=0;}));
});
test('cross-booking slot and session references rejected',()=>{
  rejected(change((d,get)=>{get('bookingSlots').rows[0].bookingId='other';}));
  rejected(change((d,get)=>{get('chargingSessions').rows[0].bookingId='other';}));
});
test('zero initial reading cannot justify automatic completion',()=>{
  rejected(change((d,get)=>{get('chargingSessions').rows[0].status='completed';}));
});
test('meter evidence stays linked and external object status remains unverified',()=>{
  rejected(change((d,get)=>{get('meterReadings').rows[0].sessionId='other';}));
  rejected(change((d,get)=>{get('meterEvidence').rows[0].externalObject='verified';}));
});
test('outbox release or revision drift stops the drill',()=>{
  rejected(change((d,get)=>{get('notificationOutbox').rows[0].state='sent';}));
  rejected(change((d,get)=>{get('notificationOutbox').rows[0].revision++;}));
});
test('unexpected session rows or additional fields are refused',()=>{
  rejected(change((d,get)=>get('authSessions').rows.push({id:'sample'})));
  rejected(change((d,get)=>{get('bookings').rows[0].extra='unused';}));
});
test('planning cannot authorize spending or infer a live recovery point',()=>{
  const p=planning();
  assert.equal(p.ceilingInr,2500);
  assert.equal(p.authorizedInr,0);
  assert.equal(p.reportedBackups,'inactive');
  assert.equal(p.regionMismatch,true);
  for(const key of ['canProvision','liveBackupVerified','liveRestoreVerified','ownerConfirmed'])assert.equal(p[key],false);
  for(const key of ['rpoMinutes','rtoMinutes','retentionDays','combinedInr'])assert.equal(p[key],null);
  assert.equal(p.release,'HOLD');
});
test('known costs can exceed the ceiling even before unknown charges',()=>{
  assert.equal(planning(2501).highEstimateOverCeiling,true);
  assert.equal(planning(0).combinedInr,null);
  for(const n of [-1,0.5,NaN,'0'])assert.throws(()=>planning(n));
});
test('separate data-loss and service recovery windows with inclusive limits',()=>{
  const timeline={point:10,incident:40,validated:100};
  assert.deepEqual(evaluateWindow(timeline),{lossWindow:30,elapsed:60,withinRpo:null,withinRto:null});
  assert.deepEqual(evaluateWindow({...timeline,rpo:30,rto:59}),
    {lossWindow:30,elapsed:60,withinRpo:true,withinRto:false});
  assert.equal(evaluateWindow({...timeline,rpo:29}).withinRpo,false);
  assert.equal(evaluateWindow({...timeline,rto:60}).withinRto,true);
});
test('time reversal and invalid recovery targets fail closed',()=>{
  for(const bad of [{point:41},{validated:39},{rpo:-1},{rto:0.5},{incident:null}]){
    assert.throws(()=>evaluateWindow({point:10,incident:40,validated:100,...bad}));
  }
});
test('CLI rejects unrecognized modes without echoing arguments or environment',()=>{
  const tool=fileURLToPath(new URL('./stagingRecovery.mjs',import.meta.url));
  const marker='private-fixture-only';
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SYSTEMROOT|WINDIR|PATH|TEMP|TMP)$/i.test(k)));
  const r=spawnSync(process.execPath,[tool,'--restore',marker],{encoding:'utf8',
    env:{...env,MONGODB_URI:marker},timeout:15000,windowsHide:true});
  assert.equal(r.status,1);
  assert.match(r.stderr,/FAIL: Step 318/);
  assert.ok(!(r.stdout+r.stderr).includes(marker));
});
