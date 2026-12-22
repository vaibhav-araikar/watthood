// Local planning evidence only. No provider clients, network requests, credentials or apply mode.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {review} from './stagingAwsPlan.mjs';

const load=name=>readFileSync(new URL(name,import.meta.url));
const checks={
  domainControl:'Domain control unverified',
  privateDnsTested:'Private DNS unverified',
  trustedTlsTested:'Trusted TLS unverified',
  privateClientTested:'Owner-only HTTPS access unverified',
  stopAndRevokeTested:'Shutdown and revocation untested'
};
const costs=['awsExistingInr','atlasMonthlyInr','otherInr'];
const fields=['accountPlan','projectRegion','atlasLocation','atlasTier',...Object.keys(checks),...costs].sort();
function requireValid(ok) {
  if(!ok) throw new Error('Invalid offline review');
}

function parse(raw) {
  try {
    requireValid(typeof raw==='string' && raw.length<=4096);
    const value=JSON.parse(raw);
    // All accepted strings are fixed ASCII labels without spaces or escape sequences.
    requireValid(raw.replace(/[ \r\n\t]/g,'')===JSON.stringify(value));
    requireValid(isDeepStrictEqual(Object.keys(value).sort(),fields));
    requireValid(value.accountPlan==='free' && value.atlasLocation==='Mumbai' && value.atlasTier==='free');
    requireValid(['ap-southeast-2','ap-south-1'].includes(value.projectRegion));
    for(const key of Object.keys(checks)) requireValid(typeof value[key]==='boolean');
    for(const key of costs) {
      const n=value[key];
      requireValid(n===null || (Number.isSafeInteger(n) && n>=0 && n<=1000000));
    }
    return value;
  } catch { throw new Error('Invalid offline review'); }
}

// USD rates in ten-thousandths. Use two storage assumptions until a regional quote is available.
export function sydneyCosts(hours=24) {
  requireValid(Number.isInteger(hours) && hours>=0 && hours<=744);
  return [960,1920].map(disk=>{
    const units=264*hours+20*disk+5000+20000;
    return Math.ceil(units*120/10000);
  });
}

export function assess(raw) {
  const proposal=load('stagingAwsPlan.example.json').toString();
  const prior=review(proposal,load('stagingHost.example.json').toString(),
    load('stagingHosting.example.json').toString(),load('../backend/src/config/stagingIndexPlan.json'));
  const {candidate,monthlyCeilingInr,initialCheck}=JSON.parse(proposal);
  const input=parse(raw);
  const holds=[];
  const different=input.projectRegion!==candidate.region;
  if(different) holds.push('AWS project differs from the Mumbai proposal. No region selected for deployment');
  const scenarios=different ? sydneyCosts(candidate.monthlyHours) : [prior.scenarios[0].totalInr];
  for(const [key,reason] of Object.entries(checks)) if(!input[key]) holds.push(reason);
  const missing=costs.filter(k=>input[k]===null);
  const known=costs.reduce((total,k)=>total+(input[k]??0),0);
  const combined=missing.length ? null : scenarios.map(n=>n+known);
  if(missing.length) holds.push('Incomplete monthly amounts for '+missing.join(', '));
  const exceeds=scenarios.at(-1)+known>monthlyCeilingInr;
  if(exceeds) holds.push('High cost scenario exceeds the combined ceiling');
  holds.push('Regional quote, account permissions and actual credit terms require review',
    'Operating owners, test dates, teardown and explicit authorization pending');
  return {
    proposal:candidate.region,project:input.projectRegion,regionMismatch:different,
    scenarios,combined,monthlyCeilingInr,exceedsWithKnownCosts:exceeds,
    health:initialCheck.health,atlas:initialCheck.atlas,backend:initialCheck.backend,
    release:prior.release,authorizedInr:prior.approvedSpendInr,canProvision:false,holds
  };
}

function runTests() {
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(k)));
  const cwd=fileURLToPath(new URL('./',import.meta.url));
  const run=args=>spawnSync(process.execPath,args,{env,cwd,encoding:'utf8',timeout:150000,
    windowsHide:true,maxBuffer:2*1024*1024});
  const old=run(['stagingAwsPlan.mjs','--verify']);
  requireValid(old.status===0 && !old.error);
  for(const summary of ['PASS: stagingHost 24/24','PASS: stagingAwsPlan 14/14']) {
    requireValid(old.stdout.split(/\r?\n/).includes(summary));
    console.log(summary);
  }
  const test=run(['--test','--test-reporter=tap','stagingReadiness.test.mjs']);
  const count=k=>Number(test.stdout?.match(new RegExp('^# '+k+' ([0-9]+)\\r?$','m'))?.[1]);
  const n=count('pass');
  requireValid(!test.error && test.status===0 && n>0 && n===count('tests') &&
    ['fail','skipped','cancelled','todo'].every(k=>count(k)===0));
  console.log('PASS: stagingReadiness '+n+'/'+n);
}

async function stdin() {
  const chunks=[];
  let size=0;
  for await(const chunk of process.stdin) {
    size+=chunk.length;
    requireValid(size<=4096);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

if(import.meta.main) {
  try {
    const args=process.argv.slice(2);
    requireValid(!args.length || (args.length===1 && ['--stdin','--verify'].includes(args[0])));
    const result=assess(args[0]==='--stdin'?await stdin():load('stagingReadiness.example.json').toString());
    if(args[0]==='--verify') runTests();
    console.log('Step 314 candidate '+result.proposal+' | review scenario '+result.project);
    console.log('AWS illustrations before credits, INR: '+result.scenarios.join(' / '));
    console.log('Combined monthly INR: '+(result.combined?.join(' / ')??'UNKNOWN')+' | ceiling '+result.monthlyCeilingInr);
    for(const hold of result.holds) console.log('HOLD: '+hold+'.');
    console.log('Backend '+result.backend+' | Atlas '+result.atlas+' | static health expectation HTTP '+result.health);
    console.log('PASS: Step 315 offline review only. Authorized INR 0. Provisioning blocked. RELEASE HOLD.');
  } catch {
    console.error('FAIL: Step 315 review. Check local examples, tests and arguments. RELEASE HOLD.');
    process.exitCode=1;
  }
}
