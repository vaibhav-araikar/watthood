import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {estimate, review} from './stagingAwsPlan.mjs';

const load=path=>readFileSync(new URL(path,import.meta.url));
const [proposal,host,hosting]=['stagingAwsPlan','stagingHost','stagingHosting']
  .map(s=>load(s+'.example.json').toString());
const indexes=load('../backend/src/config/stagingIndexPlan.json');
const check=(text=proposal,h=host,h2=hosting,plan=indexes)=>review(text,h,h2,plan);
function reject(change) {
  const value=JSON.parse(proposal);
  change(value);
  assert.throws(()=>check(JSON.stringify(value)),/Offline proposal rejected/);
}

test('Only the offline proposal passes, with outstanding reviews and zero authority',()=>{
  const result=check();
  assert.equal(result.release,'HOLD');
  assert.equal(result.approvedSpendInr,0);
  assert.equal(result.pending.length,7);
  assert.deepEqual(result.indexes,{collections:23,indexes:52});
  assert.deepEqual(result.scenarios.map(x=>x.totalInr),[584,1544,4184]);
  assert.equal(result.scenarios[2].overBudget,true);
});
test('Preserve Windows line endings and reject conflicting JSON keys',()=>{
  assert.deepEqual(check(proposal.replace(/\r?\n/g,'\r\n')),check());
  for (const text of [proposal.replace('{','{"mode":"apply",'),'{','null','[]',proposal+' '.repeat(9000)])
    assert.throws(()=>check(text),/Offline proposal rejected/);
});
test('Reject spend, release, added fields and removal of unresolved items',()=>{
  for(const change of [{approvedSpendInr:1},{monthlyCeilingInr:3000},{release:'GO'},
      {mode:'apply'},{unconfirmed:[]},{extra:'value'},{unconfirmed:['complete']}])
    reject(p=>Object.assign(p,change));
});
test('No expansion of the proposed host or hours',()=>{
  for(const change of [{region:'other'},{linuxHosts:2},{monthlyHours:25},{firstSessionHours:5},{gp3GB:80}])
    reject(p=>Object.assign(p.candidate,change));
});
test('No public route, extra tester, management path or TLS bypass',()=>{
  for (const change of [{tester:'team'},{client:'CloudShell'},{publicIp:true},{internetRoute:true},
      {ingress:'all'},{verifyTls:false},{management:'open'}])
    reject(p=>Object.assign(p.network,change));
});
test('Customer and admin have separate approved roots and example names',()=>{
  reject(p=>p.sites.reverse());
  reject(p=>p.sites[0].root='backend');
  reject(p=>p.sites[1].example=p.sites[0].example);
  reject(p=>p.sites.push({root:'control'}));
});
test('No backend, database, API, synthetic readiness or split rollback',()=>{
  for(const change of [{backend:'on'},{atlas:'connected'},{otherApi:'open'},{health:200},
      {health:503},{rollback:'admin-only'}]) reject(p=>Object.assign(p.initialCheck,change));
});
test('Reject host drift even if both prior examples were changed together',()=>{
  for (const edit of [h=>h.publish=true,h=>h.backend.port=80,h=>h.database.autoIndex=true,
    h=>h.customer=h.admin,h=>h.runtimeReferences.pop()]) {
    const h=JSON.parse(host); edit(h);
    const raw=JSON.stringify(h);
    assert.throws(()=>check(proposal,raw));
    assert.throws(()=>check(proposal,raw,raw));
  }
});
test('Reject an index change independent of the number of collections',()=>{
  const raw=Buffer.from(indexes); raw[20]^=1;
  assert.throws(()=>check(proposal,host,hosting,raw));
});
test('Estimate includes retained costs even at zero compute hours',()=>{
  assert.equal(estimate(0,0).awsUsd,4.324);
  assert.equal(estimate(0,24).awsUsd,4.8616);
  assert.equal(estimate(0,4).totalInr,530);
  assert.equal(estimate(800,24,1000).remainingInr,-44);
});
test('The last affordable cent and first excess cent give different decisions',()=>{
  assert.equal(estimate(1597).totalInr,2500);
  assert.equal(estimate(1597).overBudget,false);
  assert.equal(estimate(1598).totalInr,2501);
  assert.equal(estimate(1598).overBudget,true);
});
test('Hours and cost are independent checks',()=>{
  assert.equal(estimate(0,730).overHours,true);
  assert.equal(estimate(0,730).totalInr,2482);
  assert.equal(estimate(0,744).totalInr,2519);
  assert.equal(estimate(3000,24).overHours,false);
});
test('Reject negative, nonnumeric, excessive and fractional values',()=>{
  for(const n of [-1,0.1,'0',null,NaN,Infinity,1000001]){
    assert.throws(()=>estimate(n));
    assert.throws(()=>estimate(0,n));
    assert.throws(()=>estimate(0,10,n));
  }
  assert.throws(()=>estimate(0,745));
});
test('The CLI refuses apply, extra arguments and environment overrides without echo',()=>{
  const marker='private-test-marker';
  for(const args of [[],['--apply',marker],['--verify',marker]]){
    const proc=spawnSync(process.execPath,[fileURLToPath(new URL('stagingAwsPlan.mjs',import.meta.url)),...args],{
      encoding:'utf8',timeout:10000,env:{...process.env,AWS_REGION:marker,MONGODB_URI:marker}
    });
    assert.equal(proc.status,args.length?1:0);
    assert.ok(!(proc.stdout+proc.stderr).includes(marker));
    if(args.length) assert.equal(proc.stdout,'');
    else assert.match(proc.stdout,/Provisioning blocked/);
  }
});
