import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {Script} from 'node:vm';
import {reviewAws} from './stagingAwsReview.mjs';
import {worksheet} from './stagingAwsWorksheet.mjs';

const initial = reviewAws();
const region = 'ap-south-1';
const keys = Object.keys(initial.blankAmounts);
const zero = Object.fromEntries(keys.map(k => [k, '0']));
const all = initial.questions.map(([id]) => id);
const sample = (delta = {}, options = {}) =>
  reviewAws({region, notes: [], amounts: {...zero, ...delta}, ...options});
const month = delta => sample(delta).scenarios[1];
const reject = fn => assert.throws(fn, /^Error: Invalid worksheet input$/);
const cli = (...args) => spawnSync(process.execPath,
  [fileURLToPath(new URL('verify-staging-aws-review.mjs', import.meta.url)), ...args],
  {encoding: 'utf8', timeout: 30000, env: {...process.env, AWS_REGION: 'offline-marker'}});
const page = worksheet();
const inline = page.match(/<script>([\s\S]*?)<\/script>/)[1];

test('Mumbai preference is separate from the Sydney example and actual deployment', () => {
  const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  const plan = read('stagingAwsPlan.example.json');
  const old = read('stagingReadiness.example.json');
  assert.equal(initial.region, region);
  assert.equal(initial.region, plan.candidate.region);
  assert.equal(old.projectRegion, 'ap-southeast-2');
  assert.equal(old.atlasLocation, 'Mumbai');
  assert.equal(initial.decision.deploymentRegion, null);
  assert.equal(initial.ceiling, 250000);
  assert.deepEqual(initial.scenarios.map(s => s.hours),
    [plan.candidate.firstSessionHours, plan.candidate.monthlyHours, 31 * 24]);
});
test('only the two relevant planning scenarios are available', () => {
  assert.match(sample({}, {region: 'ap-southeast-2'}).regionAdvice, /Comparison only/);
  for (const r of ['us-east-1', 'constructor', '__proto__', null, [region]]) reject(() => sample({}, {region: r}));
});
test('no live inputs or override switches', () => {
  for (const name of ['credits', 'allow', 'approval', 'deploy', 'host', 'uri', 'provider', 'budget', '__proto__']) {
    reject(() => sample({}, {[name]: true}));
    reject(() => sample({[name]: '0'}));
  }
});
test('each missing row keeps every monthly total unknown', () => {
  assert.equal(keys.length, 8);
  for (const key of keys) {
    const r = sample({[key]: ''});
    assert.deepEqual(r.missing, [key]);
    assert.ok(r.scenarios.every(s => s.total === null && s.status === 'UNKNOWN' && s.difference === null));
  }
});
test('confirmed zero is distinct from blank', () => {
  assert.equal(month({}).total, 0);
  assert.ok(initial.scenarios.every(s => s.total === null));
});
test('cost strings are bounded unsigned decimal amounts', () => {
  for (const raw of ['00', '1e3', '0xff', '3,000', '-1', '+4', ' 5', '5 ', '1.', '.5', '1.234', '10000000', '1\n', 'NaN']) {
    assert.deepEqual(sample({atlas: raw}).invalid, ['atlas']);
    assert.equal(month({atlas: raw}).total, null);
  }
});
test('hourly rate supports exactly up to four decimals', () => {
  assert.equal(month({hourly: '0.0001'}).total, 1);
  assert.equal(month({hourly: '0.1225'}).total, 294);
  assert.equal(month({hourly: '0.00001'}).status, 'INVALID');
});
test('do not coerce objects, numbers or booleans into currency', () => {
  for (const raw of [false, 0, [], {}, undefined, null]) reject(() => sample({other: raw}));
});
test('require every line and reject inherited amounts', () => {
  const {hourly, ...rest} = zero;
  reject(() => sample({}, {amounts: rest}));
  reject(() => sample({}, {amounts: Object.assign(Object.create({hourly}), rest)}));
});
test('all fixed amounts are counted once per scenario with 4 hours inside 24', () => {
  const r = sample({hourly: '3.5', atlas: '20', disk: '10', existing: '20', names: '100',
    operations: '25.12', network: '44.88', other: '100'});
  assert.deepEqual(r.scenarios.map(s => s.total), [33400, 40400, 292400]);
  assert.deepEqual(r.scenarios.map(s => s.difference), [216600, 209600, -42400]);
});
test('fixed services count even for a zero hourly rate', () => {
  assert.ok(sample({disk: '300'}).scenarios.every(s => s.total === 30000));
});
test('one paisa over the ceiling fails and equality grants nothing', () => {
  assert.equal(month({existing: '2499.99'}).status, 'BELOW LIMIT');
  assert.equal(month({existing: '2500'}).status, 'AT LIMIT');
  assert.equal(month({existing: '2500.01'}).status, 'OVER');
  assert.equal(sample({existing: '2500'}).decision.canProvision, false);
});
test('partial overrun is visible with blank or invalid remaining entries', () => {
  for (const raw of ['', 'x']) {
    const row = month({atlas: raw, existing: '2501'});
    assert.equal(row.status, 'OVER');
    assert.equal(row.known, 250100);
    assert.equal(row.total, null);
  }
});
test('a short run cannot mask an overrun if left running', () => {
  const r = sample({hourly: '5.50'});
  assert.deepEqual(r.scenarios.map(x => x.status), ['BELOW LIMIT', 'BELOW LIMIT', 'OVER']);
});
test('largest totals are safe integers', () => {
  const values = Object.fromEntries(keys.map(k => [k, k === 'hourly' ? '9999999.9999' : '9999999.99']));
  const worst = sample(values).scenarios[2];
  assert.equal(worst.total, Number((99999999999n * 744n + 99n) / 100n + 7n * 999999999n));
  assert.ok(Number.isSafeInteger(worst.total));
});
test('private preview topics stay distinct and reject unknown marks', () => {
  assert.deepEqual(all, ['A1', 'A2', 'A3', 'A4', 'A5', 'A6']);
  assert.deepEqual(sample({}, {notes: ['A1']}).pending, all.slice(1));
  for (const notes of [['B1'], ['A1', 'A1'], [null], {}, 'A1']) reject(() => sample({}, {notes}));
});
test('no combination of checklist marks approves a cloud operation', () => {
  for (const where of ['ap-south-1', 'ap-southeast-2']) {
    for (let mask = 0; mask < 64; mask++) {
      const notes = all.filter((_, i) => mask & (1 << i));
      assert.deepEqual(sample({}, {region: where, notes}).decision, {
        release: 'HOLD', approvedInr: 0, canProvision: false, deploymentRegion: null,
        backend: 'off', atlas: 'disconnected', health: 502, hostedEvidenceVerified: false
      });
    }
  }
});
test('repeated sessions do not share user figures', () => {
  const once = reviewAws();
  once.blankAmounts.hourly = '1';
  once.decision.approvedInr = 500;
  assert.deepEqual(reviewAws(), initial);
});
test('the offline page contains one hash-authorized script and no external resources', () => {
  const digest = createHash('sha256').update(inline).digest('base64');
  assert.ok(page.includes("script-src 'sha256-" + digest + "'"));
  assert.equal(page.match(/<script\b/g).length, 1);
  for (const name of ['default-src', 'connect-src', 'base-uri', 'form-action']) assert.ok(page.includes(name + " 'none'"));
  assert.doesNotMatch(page, /<form\b|(?:src|href)=|\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie|https?:\/\//i);
  assert.ok(inline.includes(reviewAws.toString().replaceAll('\r\n', '\n')));
  new Script(inline);
});
test('document controls cover all scenarios and narrow screens', () => {
  for (const id of ['cost4', 'cost24', 'cost744', 'warning', 'checks', 'amounts', 'clear', 'selfcheck']) {
    assert.equal(page.split('id="' + id + '"').length, 2);
  }
  assert.match(page, /width=device-width/);
  assert.match(page, /@media\(max-width:390px\)/);
  assert.match(page, /₹0 authorized/);
});
test('CLI displays a held result without reading the selected environment region', () => {
  const result = cli();
  assert.equal(result.status, 0);
  assert.match(result.stdout, /ap-south-1 preferred/);
  assert.match(result.stdout, /INR UNKNOWN/);
  assert.match(result.stdout, /RELEASE HOLD/);
  assert.doesNotMatch(result.stdout, /offline-marker/);
});
test('CLI generates exactly the standalone worksheet', () => {
  const result = cli('--html');
  assert.equal(result.status, 0);
  assert.equal(result.stdout.replaceAll('\r\n', '\n'), page);
});
test('CLI rejects extra arguments and cloud actions without echoing input', () => {
  for (const args of [['--apply'], ['--verify', 'offline-marker'], ['--html', '--deploy']]) {
    const result = cli(...args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /offline-marker/);
  }
});
