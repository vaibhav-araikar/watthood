import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {chooseImage, exerciseDocker, findEngine, engineState} from './stagingLinux.mjs';
import {pins, collect, result, allowedImage, dockerHosts, command, program, fallback} from './stagingLinuxPolicy.mjs';
import {isolation, completeSuite} from './stagingLinuxGuest.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const parts = collect(root);
const id = 'sha256:' + 'e'.repeat(64);
const image = {Id: id, Os: 'linux', RepoTags: ['node:' + '24.24.0-bookworm-slim'],
  RepoDigests: ['node@' + id], Config: {Env: ['NODE_VERSION=24.24.0']}};
const nonce = '1'.repeat(24);
const specimen = {
  platform: 'linux', uid: 1000, gid: 1000, version: '24.24.0',
  status: 'CapEff:\t0000000000000000\nNoNewPrivs:\t1\n',
  addresses: [{internal: true, address: '127.0.0.1'}],
  mounts: '18 7 0:13 / / ro,relatime - overlay overlay rw\n19 18 0:26 / /tmp rw,nosuid,nodev,noexec,relatime - tmpfs tmpfs rw\n'
};
const ok = stdout => ({status: 0, stdout, signal: null});
function dockerDouble(options = {}) {
  const seen = [];
  const call = (args, input) => {
    seen.push({args, input});
    switch (args[0]) {
      case 'info': return ok((options.os ?? 'linux') + '\n');
      case 'image':
        if (args[1] === 'ls') return ok(options.empty ? '' : id + '\r\n');
        if (args[1] === 'inspect') return ok(JSON.stringify([options.image ?? image]));
        if (args[1] === 'pull') return options.pullFail ? {status: 1} : ok('');
        break;
      case 'run': {
        const token = args.find(v => v.startsWith('--name=')).slice(-24);
        const probe = seen.filter(row => row.args[0] === 'run').length === 1;
        if (options.badProbe && probe) return ok('unknown response');
        if (options.badRun && !probe) return {status: 1, stdout: 'do-not-log'};
        return ok('WH338 ' + token + (probe ? ' isolated\n' : ' 19 16 cleaned\n'));
      }
      case 'container': return options.cleanupFail ? {status: 1} : ok('');
    }
    throw new Error('Unexpected Docker command');
  };
  return {seen, call};
}

test('fixed Windows pipe and Linux socket never accept a remote address', () => {
  assert.deepEqual(dockerHosts('win32'), ['npipe:////./pipe/dockerDesktopLinuxEngine', 'npipe:////./pipe/docker_engine']);
  assert.deepEqual(dockerHosts('linux'), ['unix:///var/run/docker.sock']);
  assert.throws(() => dockerHosts('tcp://example.test'));
});
test('the payload is restricted to the two suites and their approved inputs', () => {
  assert.equal(parts.length, 18);
  assert.equal(Object.keys(pins).length, 18);
  for (const key of Object.keys(pins)) {
    assert.match(key, /^(scripts|backend\/src)\//);
    assert.doesNotMatch(key, /\.env|node_modules|\.zip|\.pem|\.key|\.git|credentials\//i);
  }
});
test('CRLF and unrelated files do not alter the normalized payload, mismatches fail', t => {
  const tmp = mkdtempSync(join(tmpdir(), 'wh338-test-'));
  t.after(() => rmSync(tmp, {force: true, recursive: true, maxRetries: 3}));
  const keys = Object.keys(pins);
  keys.forEach((key, i) => {
    const name = join(tmp, key);
    mkdirSync(dirname(name), {recursive: true});
    writeFileSync(name, Buffer.from(parts[i], 'base64').toString().replaceAll('\n', '\r\n'));
  });
  writeFileSync(join(tmp, '.env'), 'do-not-include');
  assert.deepEqual(collect(tmp), parts);
  writeFileSync(join(tmp, keys[0]), 'modified');
  assert.throws(() => collect(tmp));
});
test('images need a local Linux ID and official repository digest metadata', () => {
  assert.ok(allowedImage(image));
  assert.ok(allowedImage({...image, RepoDigests: ['docker.io/library/node@' + id]}));
  for (const change of [{Os:'windows'}, {Id:'node:latest'}, {RepoDigests:[]},
    {RepoDigests:['other/node@' + id]}, {RepoTags:['other/node:24']}]) assert.ok(!allowedImage({...image, ...change}));
});
test('reject unexpected volumes, health commands and process overrides', () => {
  for (const change of [{Volumes:{'/data':{}}}, {Healthcheck:{Test:['CMD', 'x']}},
    {Env:['NODE_VERSION=24.24.0','NODE_OPTIONS=x']}, {Env:['NODE_VERSION=22.0.0']}]) {
    assert.ok(!allowedImage({...image, Config: {...image.Config, ...change}}));
  }
});
test('local image selection avoids registry access', () => {
  const {seen, call} = dockerDouble();
  assert.equal(chooseImage(call, true), id);
  assert.equal(seen.filter(x => x.args[1] === 'pull').length, 0);
});
test('missing image requires explicit download mode', () => {
  const {call, seen} = dockerDouble({empty: true});
  assert.throws(() => chooseImage(call, false));
  assert.equal(seen.length, 1);
});
test('download uses one fixed Docker Hub reference and inspects the result', () => {
  const {call, seen} = dockerDouble({empty: true});
  assert.equal(chooseImage(call, true), id);
  assert.deepEqual(seen.filter(x => x.args[1] === 'pull').map(x => x.args),
    [['image', 'pull', '--quiet', 'docker.io/library/node:24.24.0-bookworm-slim']]);
  assert.equal(seen.at(-1).args.at(-1), fallback);
  assert.ok(seen.every(item => item.input === undefined));
});
test('failed pull and occupied unsuitable tag cannot send code', () => {
  for (const config of [{empty:true,pullFail:true},{image:{...image,RepoDigests:[]}}]) {
    const {call, seen} = dockerDouble(config);
    assert.throws(() => chooseImage(call, true));
    assert.ok(seen.every(item => !item.input));
  }
});
test('container options exclude mounts, host networking, ports and privilege elevation', () => {
  const args = command(id, nonce);
  for (const flag of ['--rm','--pull=never','--network=none','--read-only','--user=1000:1000','--cap-drop=ALL',
    '--security-opt=no-new-privileges=true','--log-driver=none','--pids-limit=128','--memory=512m']) assert.ok(args.includes(flag));
  assert.doesNotMatch(args.join(' '), /--privileged|--publish|--mount|--volume|--env|--pid=host|--network=host/);
  assert.deepEqual(args.slice(-3), [id, '--input-type=module', '-']);
  assert.throws(() => command('node:latest', nonce));
  assert.throws(() => command(id, '--mount'));
});
test('isolation requires Linux, the expected UID and GID and a compatible runtime', () => {
  assert.ok(isolation(specimen));
  assert.ok(isolation({...specimen,version:'26.12.1'}));
  for (const change of [{uid:0},{gid:0},{platform:'win32'},{version:'22.2.0'}]) assert.ok(!isolation({...specimen, ...change}));
});
test('an extra network address or missing loopback fails', () => {
  assert.ok(!isolation({...specimen,addresses:[]}));
  assert.ok(!isolation({...specimen,addresses:[...specimen.addresses,{address:'192.0.2.1',internal:false}]}));
});
test('the guest enforces permissions and actual mount flags', () => {
  for (const s of ['noexec','nodev','nosuid','ro,','- tmpfs']) assert.ok(!isolation({...specimen,mounts:specimen.mounts.replace(s,'')}));
  for (const status of ['NoNewPrivs:\t1',specimen.status.replace('\t1','\t0'),specimen.status.replace('00','01')]) {
    assert.ok(!isolation({...specimen,status}));
  }
});
test('isolation probe has no payload and the second run uses the same ID', () => {
  const {call, seen} = dockerDouble();
  exerciseDocker(call, id, parts);
  const runs = seen.filter(x => x.args[0] === 'run');
  assert.equal(runs.length, 2);
  assert.ok(!runs[0].input.includes(parts[0]));
  assert.ok(runs[1].input.includes(parts[0]));
  assert.ok(runs.every(x => x.args.includes(id)));
  assert.ok(!program(nonce).includes('backend/src/server.js'));
  assert.equal(seen.filter(x => x.args[0] === 'container').length, 2);
});
test('failed probe or cleanup stops before any source transfer', () => {
  for (const config of [{badProbe:true},{cleanupFail:true}]) {
    const {call, seen} = dockerDouble(config);
    assert.throws(() => exerciseDocker(call, id, parts));
    assert.equal(seen.filter(x => x.args[0] === 'run').length, 1);
    assert.ok(!seen.some(x => x.input?.includes(parts[0])));
  }
});
test('unexpected diagnostic output stays private on rejection', () => {
  const {call} = dockerDouble({badRun:true});
  assert.throws(() => exerciseDocker(call, id, parts), err => !err.message.includes('do-not-log'));
});
test('result requires a fresh marker, exact totals and successful exit', () => {
  const text = 'WH338 ' + nonce + ' 19 16 cleaned\n';
  assert.ok(result(ok(text), nonce, true));
  for (const bad of [text+'extra',text.replace('19','16'),text.replace(nonce,'wrong'),text.replace('cleaned','')]) {
    assert.ok(!result(ok(bad),nonce,true));
  }
  assert.ok(!result({...ok(text),status:1},nonce,true));
  assert.ok(!result(ok(text),nonce,false));
});
test('partial, duplicate and skipped TAP results fail', () => {
  const sample = '# tests 16\n# pass 16\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';
  assert.ok(completeSuite(sample,16));
  for (const bad of ['not ok 2\n'+sample,sample+sample,sample.replace('pass 16','pass 15'),sample.replace('skipped 0','skipped 1')]) {
    assert.ok(!completeSuite(bad,16));
  }
});
test('guest input and digest failures occur before writing a test file', async () => {
  const {runCases} = await import('./stagingLinuxGuest.mjs');
  await assert.rejects(runCases(pins, [], completeSuite), /inventory/);
  assert.equal(parts.length,18);
});
test('unsupported flags cannot start a runtime or echo input', () => {
  const file = fileURLToPath(new URL('stagingLinux.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [file, '--deploy', 'do-not-log'], {encoding:'utf8', timeout:15000});
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.stderr, /do-not-log/);
  assert.ok(!r.stdout);
});

function probeFixture(respond, waitMs = 90000) {
  let clock = 0;
  const log = [], seen = [];
  const factory = host => (args, input, timeout) => {
    assert.deepEqual(args,['info','--format','{{.OSType}}']);
    assert.equal(input, undefined);
    assert.ok(timeout > 0 && timeout <= 8000);
    seen.push(host);
    return respond(host, seen.length);
  };
  const run = () => findEngine('win32', factory, {
    now: () => clock, sleep: ms => { clock += ms; }, log: line => log.push(line), waitMs
  });
  return {run, log, seen, time:() => clock};
}
const unavailable = {status: 1, stderr: 'The system cannot find the file specified'};
test('prefer the Docker Desktop Linux pipe when ready', () => {
  const f = probeFixture(() => ok('linux\r\n'));
  assert.equal(typeof f.run(), 'function');
  assert.deepEqual(f.seen, [dockerHosts('win32')[0]]);
});
test('accept the default local engine when the Desktop Linux pipe is absent', () => {
  const f = probeFixture((host, i) => i === 1 ? unavailable : ok('linux\n'));
  f.run();
  assert.deepEqual(f.seen, dockerHosts('win32'));
  assert.ok(f.log.at(-1).endsWith('docker_engine'));
});
test('an engine that is still starting can become ready', () => {
  const f = probeFixture((host,i) => i < 5 ? {status:1,stderr:'Internal Server Error'} : ok('linux'));
  f.run();
  assert.equal(f.time(),6000);
  assert.equal(f.seen.length,5);
});
test('missing pipes stop at a bounded deadline without sending any payload', () => {
  const f = probeFixture(() => unavailable);
  assert.throws(f.run,/engine is unavailable/);
  assert.equal(f.time(),90000);
  assert.ok(f.seen.length <= 60);
});
test('Windows containers cannot satisfy the Linux check', () => {
  const f = probeFixture((host, i) => i === 1 ? unavailable : ok('windows\r\n'));
  assert.throws(f.run,/Windows container mode/);
  assert.equal(f.time(),0);
});
test('a permission problem is distinguished from startup and private text stays hidden', () => {
  const f = probeFixture(() => ({status:1, stderr:'ACCESS IS DENIED. PRIVATE-MARKER'}));
  assert.throws(f.run, e => /Access denied/.test(e.message) && !e.message.includes('PRIVATE-MARKER'));
  assert.ok(!f.log.join('').includes('PRIVATE-MARKER'));
  assert.equal(f.time(),0);
});
test('CLI format errors do not imply a stopped engine', () => {
  const f = probeFixture(() => ({status:1,stderr:"template: can't evaluate field"}));
  assert.throws(f.run,/CLI rejected/);
  assert.equal(f.time(),0);
});
test('API mismatch is reported separately', () => {
  const f = probeFixture(() => ({status:1,stderr:'client version is too new'}));
  assert.throws(f.run,/API versions/);
});
test('timeouts and launch errors are classified from process errors', () => {
  assert.equal(engineState({status:null,error:{code:'ENOENT'}}),'cli-start');
  assert.equal(engineState({status:null,error:{code:'EACCES'}}),'permission');
  const f = probeFixture(() => ({status:null,error:{code:'ETIMEDOUT'}}),4500);
  assert.throws(f.run,/timed out/);
  assert.equal(f.time(),4500);
});
test('an empty or ambiguous OS result cannot start image selection', () => {
  for (const text of ['','linux\nwindows','unknown','not-linux']) {
    const f = probeFixture(() => ok(text));
    assert.throws(f.run,/did not identify/);
  }
});
test('a failed CLI response that includes linux is rejected', () => {
  const f = probeFixture(() => ({status:1,stdout:'linux\n',stderr:'WSL backend unavailable'}),4500);
  assert.throws(f.run,/WSL/);
  assert.equal(f.time(),4500);
});
test('normalize only a complete bare Docker image identifier', () => {
  const {call} = dockerDouble();
  assert.equal(chooseImage(args => args[1] === 'ls' ? ok(id.slice(7)) : call(args),false), id);
  assert.throws(() => chooseImage(args => args[1] === 'ls' ? ok('abc') : call(args),false),/inventory/);
});
