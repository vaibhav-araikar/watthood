import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {context,observations,rehearsal,exercise} from './stagingReleaseDrill.mjs';
import {readiness} from './stagingRelease.mjs';
import {reply} from './stagingMonitoring.mjs';
import {indexPlan} from '../backend/src/config/stagingIndexes.js';
import {startupPolicy} from '../backend/src/config/stagingPolicy.js';
import {staging} from './backendConfigurationFixture.mjs';

const ctx=context();
function begin(){
  const r=rehearsal();
  const old=r.snapshot();
  const selected=r.switchPair(old,ctx);
  return {r,old,selected};
}
function blockBefore(edit){
  const r=rehearsal(),initial=r.snapshot();
  const evidence={...ctx};
  edit(r.copies,evidence);
  assert.throws(()=>r.switchPair(initial,evidence));
  assert.deepEqual(r.snapshot(),initial);
}
function checkClosed(r){
  assert.equal(r.snapshot().traffic,'closed');
  assert.equal(r.snapshot().release,'HOLD');
}
function corrupt(pair,key){pair.files.get(key)[0]^=1;}
function failedSmoke(sample){
  const {r,selected}=begin();
  assert.throws(()=>r.inspect(selected,ctx,sample));
  assert.equal(r.snapshot().phase,'failed');
  checkClosed(r);
  return r;
}

test('end to end failure drill restores both sites and keeps live traffic closed',()=>{
  assert.deepEqual(exercise(),{restored:true,collections:23,indexes:52,release:'HOLD',traffic:'closed'});
});
test('clean switch and explicit rollback require two post-selection checks',()=>{
  const {r,old,selected}=begin();
  assert.notEqual(selected.id,old.id);
  assert.equal(selected.phase,'pending-check');
  const candidate=r.inspect(selected,ctx,observations());
  assert.equal(candidate.phase,'verified');
  const prior=r.rollback(candidate,ctx);
  assert.equal(prior.id,old.id);
  assert.equal(prior.phase,'pending-check');
  assert.equal(r.inspect(prior,ctx,observations()).phase,'verified');
  checkClosed(r);
});
test('selection uses one identity for both separate private roots',()=>{
  const r=rehearsal();
  for(const pair of Object.values(r.copies)){
    const data=JSON.parse(pair.files.get('control/hosting.json'));
    assert.deepEqual(data.sites.map(s=>s.root),['frontend/dist','admin/dist']);
    assert.equal(data.pairedBuild,pair.id);
    assert.equal(data.access,'private-network');
    assert.equal(data.publish,false);
    assert.equal(data.release,'HOLD');
    assert.equal(data.health.forwardCredentials,false);
    assert.equal(data.health.followRedirects,false);
  }
});
test('stale or unknown selection cannot start a switch',()=>{
  const r=rehearsal(),old=r.snapshot();
  for(const change of [{id:null},{id:r.copies.candidate.id},{generation:1},{selected:'other'}])
    assert.throws(()=>r.switchPair({...old,...change},ctx));
  assert.deepEqual(r.snapshot(),old);
});
test('prior identity returning does not revive a stale selection token',()=>{
  const {r,old,selected}=begin();
  const checked=r.inspect(selected,ctx,observations());
  const restored=r.rollback(checked,ctx);
  assert.equal(restored.id,old.id);
  assert.equal(restored.generation,2);
  assert.throws(()=>r.inspect(old,ctx,observations()));
  assert.throws(()=>r.switchPair(old,ctx));
});
test('cannot switch again or skip a pending verification',()=>{
  const {r,selected}=begin();
  assert.throws(()=>r.switchPair(selected,ctx));
  assert.throws(()=>r.rollback(selected,ctx));
  checkClosed(r);
});
test('prior release must exist and be intact before switch',()=>{
  blockBefore(({prior})=>prior.files.delete('frontend/dist/index.html'));
  blockBefore(({prior})=>corrupt(prior,'admin/dist/index.html'));
});
test('changed candidate and wrong revision refuse selection',()=>{
  blockBefore(({candidate})=>corrupt(candidate,'frontend/dist/index.html'));
  blockBefore(({candidate,prior})=>{candidate.revision=prior.revision;});
  blockBefore(({candidate,prior})=>{candidate.id=prior.id;});
});
test('candidate cannot borrow even one member of another build',()=>{
  blockBefore(({candidate,prior})=>candidate.files.set('admin/dist/index.html',prior.files.get('admin/dist/index.html')));
});
test('lazy chunks and unexpected entries are covered',()=>{
  blockBefore(({candidate})=>candidate.files.delete('admin/dist/assets/detail-22222222.js'));
  blockBefore(({candidate})=>corrupt(candidate,'frontend/dist/assets/detail-22222222.js'));
  blockBefore(({candidate})=>candidate.files.set('extra',Buffer.from('sample')));
});
test('tampering with either control is rejected',()=>{
  for(const key of ['control/hosting.json','control/release.json'])blockBefore(({candidate})=>corrupt(candidate,key));
});
test('a complete but different package cannot replace the pinned candidate',()=>{
  blockBefore(copies=>{copies.candidate=copies.prior;});
});
test('checked backend files and index plan require exact fingerprints',()=>{
  for(const key of ['sourceSet','indexPlan'])blockBefore((_,value)=>{value[key]='0'.repeat(64);});
});
test('unknown exclusivity, changed health contract or public access blocks selection',()=>{
  for(const edit of [{exclusive:null},{path:'/other'},{privateOnly:false},{extra:true}])
    blockBefore((_,value)=>Object.assign(value,edit));
});
test('backend activation, connection or writes cannot enter a static switch',()=>{
  for(const edit of [{backend:'on'},{atlas:'connected'},{databaseWrites:1}])
    blockBefore((_,value)=>Object.assign(value,edit));
});
test('missing, planned, applied and uncertain migration states are refused',()=>{
  for(const migration of [undefined,'planned','applied','blocked','unknown'])
    blockBefore((_,value)=>{value.migration=migration;});
});
test('both origins must report the expected offline response',()=>{
  for(const key of ['customer','admin']){
    failedSmoke({...observations(),[key]:null});
    failedSmoke({...observations(),[key]:reply(503)});
    failedSmoke({...observations(),[key]:reply(200)});
  }
});
test('a static 502 cannot hide upstream traffic or failed TLS evidence',()=>{
  for(const change of [{upstreamCalls:1},{trustedTls:false},{setCookie:true},{elapsedMs:4000}]){
    const samples=observations();
    Object.assign(samples.admin,change);
    failedSmoke(samples);
  }
});
test('post-switch content failure permits only an explicit checked rollback',()=>{
  const {r,old,selected}=begin();
  corrupt(r.copies.candidate,'frontend/dist/assets/detail-22222222.js');
  assert.throws(()=>r.inspect(selected,ctx,observations()));
  assert.equal(r.snapshot().selected,'candidate');
  assert.throws(()=>r.rollback(selected,ctx));
  const prior=r.rollback(r.snapshot(),ctx);
  assert.equal(prior.id,old.id);
  checkClosed(r);
});
test('changed fallback while candidate is selected prevents restoration',()=>{
  const r=failedSmoke({});
  const last=r.snapshot();
  corrupt(r.copies.prior,'admin/dist/index.html');
  assert.throws(()=>r.rollback(last,ctx));
  assert.deepEqual(r.snapshot(),last);
});
test('runtime or schema drift between checks cannot be rolled back as static content',()=>{
  const r=failedSmoke({});
  const last=r.snapshot();
  for(const delta of [{sourceSet:'new'},{indexPlan:'other'},{migration:'unknown'},{exclusive:false}]){
    assert.throws(()=>r.rollback(last,{...ctx,...delta}));
    assert.deepEqual(r.snapshot(),last);
  }
});
test('failure of restored pair leaves access closed with no automatic retry',()=>{
  const r=failedSmoke({});
  const prior=r.rollback(r.snapshot(),ctx);
  corrupt(r.copies.prior,'frontend/dist/index.html');
  assert.throws(()=>r.inspect(prior,ctx,observations()));
  assert.equal(r.snapshot().phase,'failed');
  assert.throws(()=>r.rollback(r.snapshot(),ctx));
  checkClosed(r);
});

// Link the reviewed migration module with no working DB driver. Call only pure decision functions.
async function decisions(){
  const deny=()=>{throw new Error('Database calls unavailable');};
  const deps={
    'node:crypto':{createHash},'./stagingFixture.mjs':{isMigrationName:deny},
    'mongoose':{default:Object.freeze({})},'../src/config/stagingPolicy.js':{startupPolicy},
    '../src/config/stagingIndexes.js':{indexPlan,inspectStagingIndexes:deny,
      verifySchemaPlan:deny,inspectionDiagnostic:deny}
  };
  const scope=vm.createContext({});
  const source=readFileSync(new URL('../backend/scripts/stagingMigration.mjs',import.meta.url),'utf8');
  const module=new vm.SourceTextModule(source,{context:scope});
  await module.link(id=>new vm.SyntheticModule(Object.keys(deps[id]),function(){
    for(const [key,val] of Object.entries(deps[id]))this.setExport(key,val);
  },{context:scope}));
  await module.evaluate();
  const {migrationPlan,migrationRequest}=module.namespace;
  return {migrationPlan,migrationRequest};
}
function inventory(){
  return {collections:23,indexes:52,rows:Object.keys(indexPlan()).map(name=>({name,status:'ready'}))};
}
const target={host:'sample.invalid',dbName:'watthood_staging',setName:'fixture'};
test('migration decision helper leaves an intact schema unchanged',async()=>{
  const {migrationPlan}=await decisions();
  const r=migrationPlan(inventory(),target);
  assert.equal(r.status,'ready');
  assert.equal(r.create.length,0);
});
test('incomplete or reordered index inventory is refused',async()=>{
  const {migrationPlan}=await decisions();
  assert.throws(()=>migrationPlan({...inventory(),indexes:51},target));
  const report=inventory();
  report.rows.reverse();
  assert.throws(()=>migrationPlan(report,target));
});
test('conflicting slot index blocks the entire proposed migration',async()=>{
  const {migrationPlan}=await decisions();
  const report=inventory();
  report.rows[0].status='absent';
  report.rows.find(row=>row.name==='bookingSlots').status='review';
  const result=migrationPlan(report,target);
  assert.equal(result.status,'blocked');
  assert.equal(result.blocked[0],'bookingSlots');
  assert.equal(result.create,undefined);
});
test('missing collections only produce a plan and the plan changes when the target changes',async()=>{
  const {migrationPlan}=await decisions();
  const report=inventory();
  report.rows.find(row=>row.name==='bookingSlots').status='absent';
  const r=migrationPlan(report,target);
  assert.equal(r.status,'planned');
  assert.equal(r.create.length,1);
  assert.equal(r.create[0].indexes,2);
  assert.notEqual(r.planId,migrationPlan(report,{...target,setName:'different'}).planId);
});
test('planning has no implicit approval or apply path',async()=>{
  const {migrationRequest}=await decisions();
  const env=staging();
  assert.equal(migrationRequest(env,[]).approval,null);
  assert.throws(()=>migrationRequest(env,['--apply','1'.repeat(64)]),/confirmation required/);
  assert.throws(()=>migrationRequest({...env,WATTHOOD_STAGING_MIGRATION:'unexpected'},[]),/Remove/);
});
test('preview and runtime decisions remain separated and closed',()=>{
  const r=readiness();
  assert.deepEqual(Object.values(r.stages).map(a=>a.length),[6,4,2]);
  assert.equal(r.canProvision,false);
  assert.equal(r.release,'HOLD');
  assert.equal(r.backend,'off');
  assert.equal(r.atlas,'disconnected');
});
test('unselected region and unverified total cannot become spending authority',()=>{
  const r=readiness();
  assert.notEqual(r.project,r.proposal);
  assert.equal(r.combined,null);
  assert.equal(r.authorized,0);
  assert.equal(r.ceiling,2500);
});
test('CLI refuses deployment flags without echoing input or environment',()=>{
  const cli=fileURLToPath(new URL('./stagingRelease.mjs',import.meta.url));
  const marker='private-sample-only';
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SYSTEMROOT|WINDIR|PATH|TEMP|TMP)$/i.test(k)));
  const r=spawnSync(process.execPath,[cli,'--deploy',marker],{encoding:'utf8',env:{...env,MONGODB_URI:marker},
    timeout:15000,windowsHide:true});
  assert.equal(r.status,1);
  assert.match(r.stderr,/FAIL: Step 320/);
  assert.ok(!(r.stdout+r.stderr).includes(marker));
});
