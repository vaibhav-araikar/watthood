// Read-only review of a fixed proposal. No AWS SDK, provisioning path or runtime configuration.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual as equal} from 'node:util';
import {checkPlan} from './stagingHost.mjs';

const read = name => readFileSync(new URL(name, import.meta.url));
const ceiling = 2500;
const monthlyHours = 24;
const candidate = {
  region:'ap-south-1', instance:'t3.small', linuxHosts:1, gp3GB:20,
  firstSessionHours:4, monthlyHours
};
const pending = [
  'AWS plan and credit expiry', 'Atlas tier, region and monthly cost',
  'owned DNS and trusted TLS', 'regional quote and total bill',
  'access, billing and revocation owners', 'start, shutdown and teardown dates',
  'explicit provisioning approval'
];
function requirePlan(ok) {
  if (!ok) throw new Error('Offline proposal rejected');
}

// Integer USD units of 0.0001 avoid rounding at the budget boundary.
// The 100 INR/USD assumption plus 20% reserve gives 120 INR per USD.
export function estimate(atlasCents, hours = monthlyHours, extraInr = 0) {
  for (const [n, max] of [[atlasCents,1000000],[hours,744],[extraInr,1000000]])
    requirePlan(Number.isInteger(n) && n >= 0 && n <= max);
  const compute = 224 * hours;
  const storage = 912 * candidate.gp3GB;
  const dns = 5000, other = 20000;
  const aws = compute + storage + dns + other;
  const totalInr = Math.ceil((aws + atlasCents*100)*120/10000) + extraInr;
  return {
    awsUsd:aws/10000, totalInr, remainingInr:ceiling-totalInr,
    overBudget:totalInr>ceiling, overHours:hours>monthlyHours
  };
}

function parse(raw) {
  requirePlan(typeof raw==='string' && raw.length<=8192);
  const value=JSON.parse(raw);
  // No string in these input contracts contains repeated whitespace.
  // Remove whitespace only outside strings so duplicate keys cannot collapse.
  const compact=raw.replace(/"(?:[^"\\]|\\.)*"|[ \r\n\t]+/g, token=>token[0]==='"'?token:'');
  requirePlan(compact===JSON.stringify(value));
  return value;
}

export function review(raw,hostRaw,hostingRaw,indexBytes) {
  try {
    const plan=parse(raw), host=parse(hostRaw);
    requirePlan(equal(host,parse(hostingRaw)));
    requirePlan(equal(host,{
      version:1,mode:'private-rehearsal',customer:'https://app.stage.example.test',
      admin:'https://admin.stage.example.test',access:'private-network',tlsPort:443,
      backend:{address:'127.0.0.1',port:5000,method:'GET',path:'/api/v1/health'},
      database:{name:'watthood_staging',tls:true,autoCreate:false,autoIndex:false},
      runtimeReferences:['STAGING_MONGODB_HOST','MONGODB_URI','JWT_ACCESS_SECRET','OTP_HASH_SECRET'],
      rollback:'paired-static-builds',publish:false
    }));
    requirePlan(equal(plan,{
      step:314,mode:'offline-proposal',release:'HOLD',approvedSpendInr:0,monthlyCeilingInr:ceiling,
      candidate,
      network:{tester:'owner-only',client:'CloudShell VPC',ingress:'tester security group to TCP 443 only',
        publicIp:false,internetRoute:false,management:'closed',verifyTls:true},
      sites:[{example:host.customer,root:'frontend/dist'},{example:host.admin,root:'admin/dist'}],
      initialCheck:{backend:'off',atlas:'disconnected',health:502,otherApi:'closed',rollback:host.rollback},
      unconfirmed:pending
    }));
    return {release:'HOLD', approvedSpendInr:0, indexes:checkPlan(indexBytes),
      pending:[...pending], scenarios:[0,800,3000].map(cents=>estimate(cents))};
  } catch {
    throw new Error('Offline proposal rejected');
  }
}

function tests() {
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(k)));
  for (const suite of ['stagingHost','stagingAwsPlan']) {
    const result=spawnSync(process.execPath,['--test','--test-reporter=tap',suite+'.test.mjs'],{
      cwd:fileURLToPath(new URL('./',import.meta.url)),env,encoding:'utf8',timeout:60000,
      windowsHide:true,maxBuffer:2*1024*1024
    });
    const count=label=>Number(result.stdout?.match(new RegExp('^# '+label+' ([0-9]+)\\r?$','m'))?.[1]);
    const pass=count('pass');
    if (result.error || result.status!==0 || !(pass>0 && pass===count('tests')) ||
        ['fail','skipped','cancelled','todo'].some(k=>count(k)!==0)) {
      console.error('REVIEW: '+suite+'.test.mjs');
      requirePlan(false);
    }
    console.log('PASS: '+suite+' '+pass+'/'+pass);
  }
}

if (import.meta.main) {
  try {
    const args=process.argv.slice(2);
    requirePlan(args.length===0 || (args.length===1 && args[0]==='--verify'));
    const report=review(read('stagingAwsPlan.example.json').toString(),read('stagingHost.example.json').toString(),
      read('stagingHosting.example.json').toString(),read('../backend/src/config/stagingIndexPlan.json'));
    if (args.length) tests();
    console.log('PASS: two example origins and pinned index plan '+report.indexes.collections+'/'+report.indexes.indexes+'.');
    console.log('Illustrations in INR (Atlas USD 0 / 8 / 30): '+report.scenarios.map(s=>s.totalInr).join(' / '));
    console.log('Ceiling INR 2500 combined. Authorized spend INR 0. Prices and account details unverified.');
    for (const item of report.pending) console.log('PENDING: '+item);
    console.log('PASS: Step 314 offline AWS plan only. Provisioning blocked. RELEASE HOLD.');
  } catch {
    console.error('FAIL: check Step 314 proposal, host examples, pinned plan and arguments. RELEASE HOLD.');
    process.exitCode=1;
  }
}
