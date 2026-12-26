// WattHood local Docker Desktop runner. No remote context, source mounts, Docker builds or published ports.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter, isAbsolute, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {allowedImage, collect, command, dockerHosts, fallback, program, result} from './stagingLinuxPolicy.mjs';
import {completeSuite} from './stagingLinuxGuest.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TMP|TEMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|LANG|SYSTEMDRIVE)$/i.test(key)));
class Stop extends Error {}
function need(ok, reason) { if (!ok) throw new Stop(reason); }
const ok = r => !r.error && !r.signal && r.status === 0;
// The transport is selected once. Do not retry image downloads or container launches.
export function engineState(probe) {
  const text = [probe.stderr, probe.error?.code].filter(Boolean).join(' ');
  if (ok(probe)) {
    const os = probe.stdout?.trim().toLowerCase();
    return os === 'linux' || os === 'windows' ? os : 'unexpected-output';
  }
  if (/ETIMEDOUT|deadline exceeded|timed? out/i.test(text)) return 'timeout';
  if (/EACCES|EPERM|access (is )?denied|permission denied|not authorized|forbidden|must be run with elevated/i.test(text)) return 'permission';
  if (/client version|API version|client is (?:too )?(?:new|old)/i.test(text)) return 'api-mismatch';
  if (/executing .*template|can't evaluate field|template parsing|flag provided but not defined|unknown flag/i.test(text)) return 'cli-format';
  if (probe.error) return 'cli-start';
  if (/WSL|virtualization|hyper-v/i.test(text)) return 'backend';
  if (/starting|initializing|is not ready|internal server error|service unavailable|bad gateway|connection reset|being closed|busy|unexpected EOF/i.test(text)) return 'starting';
  if (/cannot find|not found|cannot connect|connect to the docker|no such file|connection refused|not running|failed to connect|pipe has been ended/i.test(text)) return 'unavailable';
  return 'cli-error';
}

export function findEngine(platform, client, opts = {}) {
  const {now = () => performance.now(), sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms),
    waitMs = 90000, log = console.log} = opts;
  const targets = dockerHosts(platform).map(host => ({host, call: client(host), label: host.split('/').at(-1)}));
  const start = now();
  const deadline = start + waitMs;
  let last = '';
  let reportAt = 0;
  let states = [];
  for (let attempt = 0; attempt < 32; attempt++) {
    if (attempt && now() >= deadline) break;
    states = [];
    for (const target of targets) {
      const remaining = deadline - now();
      if (remaining <= 0) { if (!states.length) states.push('timeout'); break; }
      const probe = target.call(['info','--format','{{.OSType}}'], undefined, Math.max(1, Math.min(8000, Math.ceil(remaining))));
      const state = engineState(probe);
      states.push(state);
      if (state === 'linux') {
        log('PASS | Docker Linux ready | ' + target.label);
        return target.call;
      }
    }
    const summary = states.map((s,i) => targets[i].label + '=' + s).join(' | ');
    if (summary !== last || now() >= reportAt) {
      log('DOCKER | ' + summary);
      last = summary;
      reportAt = now() + 15000;
    }
    const remaining = deadline - now();
    if (remaining <= 0 || states.some(s => ['windows','api-mismatch','permission','cli-format','cli-start','unexpected-output'].includes(s))) break;
    if (attempt === 0) log('WAIT | Waiting up to 90 seconds for a local Linux engine. Open Docker Desktop if needed.');
    sleep(Math.min(3000, Math.ceil(remaining)));
  }
  const tips = {
    windows: 'Windows container mode detected. Linux containers are required. Engine settings were left unchanged.',
    permission: 'Access denied. Open Docker Desktop and PowerShell under the same authorized Windows user.',
    'api-mismatch': 'Docker CLI and engine API versions do not match. Check the installed Docker Desktop CLI.',
    'cli-format': 'Docker CLI rejected the engine query. Check the CLI version.',
    'cli-start': 'Docker CLI could not be launched. Check Docker Desktop and PATH.',
    'unexpected-output': 'Docker did not identify a Linux engine. Check Docker Desktop status.',
    backend: 'Docker reported a WSL or virtualization problem. Review the Docker Desktop startup message.',
    timeout: 'The local engine timed out. Wait for Docker Desktop to finish starting.',
    starting: 'The Docker backend did not become ready. Check Docker Desktop status.',
    unavailable: 'The local Docker engine is unavailable. Open Docker Desktop and check the engine status.',
    'cli-error': 'The Docker CLI returned an unrecognized error. Check Docker Desktop status.'
  };
  const finding = Object.keys(tips).find(key => states.includes(key)) ?? 'cli-error';
  throw new Stop(tips[finding] + ' No image pull or container run attempted.');
}

export function chooseImage(call, permitPull) {
  const list = call(['image', 'ls', '--no-trunc', '--quiet', 'node']);
  need(ok(list), 'Unable to list local Node images.');
  const ids = [...new Set(list.stdout.trim().split(/\s+/).filter(Boolean)
    .map(id => /^[a-f0-9]{64}$/.test(id) ? 'sha256:' + id : id))];
  need(ids.length <= 64 && ids.every(id => /^sha256:[a-f0-9]{64}$/.test(id)), 'Review local Node image inventory.');
  function inspect(ref) {
    const r = call(['image', 'inspect', ref]);
    need(ok(r), 'Local image inspection incomplete.');
    const rows = JSON.parse(r.stdout);
    need(Array.isArray(rows) && rows.length === 1, 'Ambiguous image.');
    return rows[0];
  }
  let occupied = false;
  for (const id of ids) {
    const image = inspect(id);
    need(image.Id === id, 'Local Node image changed during review.');
    if (allowedImage(image)) {
      console.log('INFO | using an existing Linux Node image with a Docker Hub Node repository digest');
      return id;
    }
    occupied ||= image.RepoTags?.some(tag => tag === fallback || tag.endsWith('/' + fallback));
  }
  need(permitPull, 'Compatible image missing. No download permitted in local-only mode.');
  need(!occupied, 'The fallback tag is already occupied by an unsuitable image. Preserve it.');
  console.log('INFO | compatible local image absent | downloading docker.io/library/' + fallback + ' once');
  const download = call(['image', 'pull', '--quiet', 'docker.io/library/' + fallback], undefined, 420000);
  need(ok(download), 'Node image download incomplete. Check Docker Desktop connectivity and disk space.');
  const pulled = inspect(fallback);
  need(allowedImage(pulled) && pulled.Config.Env.includes('NODE_VERSION=24.24.0'), 'Downloaded image metadata mismatch.');
  return pulled.Id;
}

export function exerciseDocker(call, image, payload) {
  for (const tests of [false, true]) {
    const nonce = randomBytes(12).toString('hex');
    const name = 'watthood-338-' + nonce;
    const input = program(nonce, tests ? payload : null);
    console.log(tests ? 'Running the two Linux suites on 18 verified files.' :
      'Checking container restrictions before sending any project input.');
    const child = call(command(image, nonce), input, tests ? 300000 : 60000);
    let cleared = false;
    for (let i = 0; i < 8; i++) {
      const list = call(['container', 'ls', '--all', '--quiet', '--filter', 'name=^/' + name + '$']);
      if (!ok(list)) break;
      if (!list.stdout.trim()) { cleared = true; break; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
    need(cleared, 'Container removal unconfirmed. Review only ' + name + ' in Docker Desktop.');
    if (!result(child, nonce, tests)) {
      const code = child.stdout?.trim().split(' ').at(-1);
      const reason = ['isolation','inventory','service','credentials','runtime'].includes(code) ? code :
        (tests ? 'Linux test execution' : 'Docker Linux isolation probe');
      throw new Stop('Review ' + reason + '. No cloud action.');
    }
    if (!tests) console.log('PASS | Linux non-root, no effective capabilities, no new privileges, read-only root, temporary storage and loopback');
  }
  console.log('PASS | Linux credentials 19/19 | private modes, hard links and symbolic links');
  console.log('PASS | Linux service 16/16 | native SIGTERM and SIGINT, IPC and idle connection closure');
  console.log('PASS | Step 338 Linux checks 35/35 | temporary files and both containers removed');
}

function docker(payload, permitPull) {
  const exe = process.platform === 'win32' ? 'docker.exe' : 'docker';
  const path = Object.entries(clean).find(([k]) => k.toUpperCase() === 'PATH')?.[1] ?? '';
  const binary = path.split(delimiter).map(p => p.replace(/^"|"$/g, '')).filter(p => isAbsolute(p))
    .map(p => join(p, exe)).find(p => existsSync(p));
  need(binary, 'Docker CLI missing from PATH. Open a PowerShell window with Docker Desktop available.');
  const dir = mkdtempSync(join(tmpdir(), 'WattHood-Docker-'));
  try {
    writeFileSync(join(dir, 'config.json'), '{}', {flag: 'wx', mode: 0o600});
    const client = host => (args, input, timeout = 30000) => spawnSync(binary, ['--host', host, '--config', dir, ...args], {
      cwd: dir, env: clean, encoding: 'utf8', timeout, killSignal: 'SIGKILL', windowsHide: true,
      input, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'], maxBuffer: 2097152
    });
    const call = findEngine(process.platform, client);
    if (payload === null) {
      console.log('PASS | Docker connection only. No image or container actions.');
      return;
    }
    const image = chooseImage(call, permitPull);
    exerciseDocker(call, image, payload);
  } finally {
    rmSync(dir, {recursive: true, force: true, maxRetries: 5, retryDelay: 250});
  }
}

function testHost() {
  const test = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'scripts/stagingLinux.test.mjs'], {
    cwd: root, env: clean, windowsHide: true, encoding: 'utf8', timeout: 60000, maxBuffer: 1048576
  });
  need(ok(test) && completeSuite(test.stdout, 32), 'Host policy checks incomplete.');
  console.log('PASS | Step 338 V2 host checks 32/32 | 18 pinned rehearsal inputs');
}

if (import.meta.main) {
  try {
    const [mode, ...extra] = process.argv.slice(2);
    need(!extra.length && ['--engine', '--verify', '--docker', '--docker-pull-if-missing'].includes(mode), 'Unsupported mode.');
    if (mode === '--engine') {
      docker(null, false);
    } else {
      const payload = collect(root);
      testHost();
      if (mode === '--verify') console.log('INFO | host verification only | no Docker command in this mode');
      else docker(payload, mode === '--docker-pull-if-missing');
    }
    console.log('HOLD | Synthetic database. No installed systemd service, AWS, Atlas or deployment. Authorized INR 0.');
  } catch (e) {
    console.error('STOP | ' + (e instanceof Stop ? e.message : 'Review inputs, runtime or local Docker setup.') + ' RELEASE HOLD.');
    process.exitCode = 1;
  }
}
