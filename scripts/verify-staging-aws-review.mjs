import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {assess} from './stagingReadiness.mjs';
import {reviewAws} from './stagingAwsReview.mjs';
import {worksheet} from './stagingAwsWorksheet.mjs';

const cwd = fileURLToPath(new URL('./', import.meta.url));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(key)));
function run(args) {
  const result = spawnSync(process.execPath, args, {
    cwd, env, encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 2097152
  });
  assert.ok(!result.error && result.status === 0);
  return result.stdout.replaceAll('\r\n', '\n');
}
function check() {
  const raw = readFileSync(new URL('stagingReadiness.example.json', import.meta.url), 'utf8');
  const prior = assess(raw);
  const model = reviewAws();
  assert.equal(model.region, prior.proposal);
  assert.equal(prior.project, 'ap-southeast-2');
  assert.equal(prior.regionMismatch, true);
  assert.equal(prior.combined, null);
  assert.equal(prior.monthlyCeilingInr * 100, model.ceiling);
  for (const key of ['backend', 'atlas', 'health', 'release', 'canProvision']) {
    assert.equal(prior[key], model.decision[key]);
  }
  assert.equal(prior.authorizedInr, model.decision.approvedInr);
  assert.equal(model.decision.deploymentRegion, null);
  assert.ok(model.scenarios.every(row => row.total === null));
}
function verify() {
  const prior = run(['stagingReadiness.mjs', '--verify']).split('\n');
  for (const name of ['stagingHost 24/24', 'stagingAwsPlan 14/14', 'stagingReadiness 13/13']) {
    assert.ok(prior.includes('PASS: ' + name));
    console.log('PASS | ' + name);
  }
  const output = run(['--test', '--test-reporter=tap', 'stagingAwsReview.test.mjs']);
  const count = key => Number(output.match(new RegExp('^# ' + key + ' ([0-9]+)$', 'm'))?.[1]);
  const n = count('tests');
  assert.equal(n, 23);
  assert.equal(count('pass'), n);
  for (const key of ['fail', 'skipped', 'cancelled', 'todo']) assert.equal(count(key), 0);
  console.log('PASS | stagingAwsReview ' + n + '/' + n);
  console.log('PASS | Step 337 offline checks | ' + (51 + n) + '/' + (51 + n));
}
if (import.meta.main) {
  let phase = 'arguments';
  try {
    const args = process.argv.slice(2);
    assert.ok(args.length === 0 || (args.length === 1 && ['--verify', '--html'].includes(args[0])));
    phase = 'Step 314 and 315 example alignment';
    check();
    if (args[0] === '--html') {
      process.stdout.write(worksheet());
    } else {
      if (args[0] === '--verify') {
        phase = 'offline planning tests';
        verify();
      }
      console.log('PLAN | Mumbai ap-south-1 preferred | project example Sydney ap-southeast-2 | no deployment region selected');
      console.log('HOLD | AWS plan change, domain, private DNS and trusted TLS pending. Owner-only HTTPS unverified.');
      console.log('HOLD | A1-A6 hosted evidence open | B1-B4 runtime and C1-C2 release remain separate.');
      console.log('HOLD | Combined monthly INR UNKNOWN | ceiling 2500 | authorized INR 0.');
      console.log('RELEASE HOLD | Static health expectation 502 | backend off | Atlas disconnected.');
    }
  } catch {
    console.error('STOP | Step 337 ' + phase + '. Review offline inputs and tests. RELEASE HOLD.');
    process.exitCode = 1;
  }
}
