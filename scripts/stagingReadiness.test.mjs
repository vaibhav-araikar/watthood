import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {assess,sydneyCosts} from './stagingReadiness.mjs';

const raw=readFileSync(new URL('stagingReadiness.example.json',import.meta.url),'utf8');
const example=JSON.parse(raw);
const check=overrides=>assess(JSON.stringify({...example,...overrides}));
const zero={awsExistingInr:0,atlasMonthlyInr:0,otherInr:0};
const cli=(args,input='')=>spawnSync(process.execPath,
  [fileURLToPath(new URL('stagingReadiness.mjs',import.meta.url)),...args],
  {input,encoding:'utf8',timeout:10000,env:{...process.env,AWS_REGION:'wh-test-marker',AWS_PROFILE:'wh-test-marker'}});

test('Keep the Sydney observation separate from the Mumbai proposal',()=>{
  const value=assess(raw);
  assert.equal(value.project,'ap-southeast-2');
  assert.equal(value.proposal,'ap-south-1');
  assert.equal(value.regionMismatch,true);
  assert.deepEqual(value.scenarios,[607,837]);
  assert.equal(value.combined,null);
  assert.equal(value.holds.length,9);
});
test('Keep real backend and database access off',()=>{
  const result=check({});
  assert.equal(result.atlas,'disconnected');
  assert.equal(result.health,502);
  assert.equal(result.backend,'off');
});
test('Matching Mumbai does not authorize spending',()=>{
  const result=check({projectRegion:'ap-south-1',...zero});
  assert.equal(result.regionMismatch,false);
  assert.deepEqual(result.combined,[584]);
  assert.equal(result.authorizedInr,0);
  assert.equal(result.canProvision,false);
});
test('An unknown bill is different from an explicitly zero bill',()=>{
  for(const field of Object.keys(zero)) assert.equal(check({...zero,[field]:null}).combined,null);
  assert.deepEqual(check(zero).combined,[607,837]);
});
test('Retained disk and DNS are counted when compute is stopped',()=>{
  assert.deepEqual(sydneyCosts(0),[531,761]);
  assert.deepEqual(sydneyCosts(730),[2844,3074]);
});
test('Reject invalid compute hours',()=>{
  for(const n of [-1,745,0.5,null,'4',Infinity,NaN]) assert.throws(()=>sydneyCosts(n));
});
test('Upper scenario is checked in full even with incomplete billing',()=>{
  assert.equal(check({...zero,otherInr:1663}).exceedsWithKnownCosts,false);
  assert.equal(check({...zero,otherInr:1664}).exceedsWithKnownCosts,true);
  assert.equal(check({atlasMonthlyInr:1700}).exceedsWithKnownCosts,true);
});
test('No cross-provider credits, invalid amounts or hidden approval fields',()=>{
  for(const n of [-1,0.01,'0',true,1000001])assert.throws(()=>check({awsExistingInr:n}));
  for(const k of ['credits','approved','publish','accountId','host','uri','__proto__'])
    assert.throws(()=>check({[k]:'wh-test-marker'}),/Invalid offline review/);
});
test('Missing fields, duplicate keys and invalid JSON fail closed',()=>{
  const bad={...example};delete bad.domainControl;
  for(const text of [JSON.stringify(bad),raw.replace('{','{"privateDnsTested":true,'),'[]','null','{',raw+' '.repeat(4096)])
    assert.throws(()=>assess(text),/Invalid offline review/);
  assert.deepEqual(assess(raw.replace(/\r?\n/g,'\r\n')),assess(raw));
});
test('Changes outside the reviewed project type require a new plan',()=>{
  for(const delta of [{accountPlan:'paid'},{atlasTier:'dedicated'},{atlasLocation:'Sydney'},
    {projectRegion:'other'},{privateClientTested:'true'}]) assert.throws(()=>check(delta));
});
test('Even complete operator assertions leave provisioning blocked',()=>{
  const result=check({...zero,projectRegion:'ap-south-1',domainControl:true,privateDnsTested:true,
    trustedTlsTested:true,privateClientTested:true,stopAndRevokeTested:true});
  assert.equal(result.release,'HOLD');
  assert.equal(result.holds.length,2);
  assert.equal(result.canProvision,false);
});
test('Only allow bounded input, never echo command arguments or inherited values',()=>{
  for(const [args,text] of [[['--apply','wh-test-marker'],''],[['--stdin'],'wh-test-marker'.repeat(400)],
    [['--stdin'],JSON.stringify({...example,extra:'wh-test-marker'})]]){
    const r=cli(args,text);
    assert.equal(r.status,1);
    assert.equal(r.stdout,'');
    assert.ok(!r.stderr.includes('wh-test-marker'));
  }
});
test('A local what-if calculation reports totals without changing the default',()=>{
  const custom=cli(['--stdin'],JSON.stringify({...example,...zero,otherInr:100}));
  assert.equal(custom.status,0);
  assert.match(custom.stdout,/Combined monthly INR: 707 \/ 937/);
  const report=cli([]);
  assert.equal(report.status,0);
  assert.match(report.stdout,/Combined monthly INR: UNKNOWN/);
  assert.ok(!report.stdout.includes('wh-test-marker'));
});
