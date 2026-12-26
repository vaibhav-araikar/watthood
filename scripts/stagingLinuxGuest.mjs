// These functions are serialized into the isolated Linux process. No source paths on the host are passed.
export function isolation(info) {
  const {platform, uid, gid, status, mounts, addresses, version} = info;
  const rows = mounts.split('\n').map(line => line.split(' '));
  const at = path => rows.filter(row => row[4] === path);
  const opts = row => row[5]?.split(',') ?? [];
  const root = at('/');
  const tmp = at('/tmp');
  return platform === 'linux' && uid === 1000 && gid === 1000 &&
    /^(?:24\.(?:1[2-9]|[2-9]\d)|26\.\d{1,2})\.\d+$/.test(version) &&
    /^NoNewPrivs:\s*1$/m.test(status) && /^CapEff:\s*0+$/m.test(status) &&
    root.length === 1 && opts(root[0]).includes('ro') &&
    tmp.length === 1 && tmp[0][tmp[0].indexOf('-') + 1] === 'tmpfs' &&
    ['rw', 'nosuid', 'nodev', 'noexec'].every(o => opts(tmp[0]).includes(o)) &&
    addresses.some(a => a.address === '127.0.0.1') &&
    addresses.every(a => a.internal === true && ['127.0.0.1', '::1'].includes(a.address));
}

export function completeSuite(tap, count) {
  const field = name => [...tap.matchAll(new RegExp('^# ' + name + ' (\\d+)\\r?$', 'gm'))].map(m => Number(m[1]));
  const exact = (name, n) => {
    const found = field(name);
    return found.length === 1 && found[0] === n;
  };
  return !/^not ok |^Bail out!/m.test(tap) && exact('tests', count) && exact('pass', count) &&
    ['skipped', 'todo', 'fail', 'cancelled'].every(name => exact(name, 0));
}

export async function runCases(pins, parts, complete) {
  const {createHash} = await import('node:crypto');
  const {mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync} = await import('node:fs');
  const {spawnSync} = await import('node:child_process');
  const {join, dirname} = await import('node:path');
  const digest = data => createHash('sha256').update(data).digest('hex');
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const keys = Object.keys(pins);
  check(keys.length === 18 && Array.isArray(parts) && parts.length === keys.length, 'inventory');
  const root = mkdtempSync('/tmp/wh338-');
  try {
    for (const [i, name] of keys.entries()) {
      check(/^(?:scripts|backend\/src)\/(?:[a-zA-Z]+\/)?[A-Za-z0-9.-]+$/.test(name) && !name.includes('..'), 'inventory');
      const path = join(root, name);
      const bytes = Buffer.from(parts[i], 'base64');
      check(digest(bytes) === pins[name], 'inventory');
      mkdirSync(dirname(path), {recursive: true, mode: 0o700});
      writeFileSync(path, bytes, {flag: 'wx', mode: 0o600});
      check(digest(readFileSync(path)) === pins[name], 'inventory');
    }
    writeFileSync(join(root, 'backend', 'package.json'), '{"type":"module"}', {flag: 'wx', mode: 0o600});
    const cwd = join(root, 'scripts');
    const env = {PATH: '/usr/local/bin:/usr/bin:/bin', TMPDIR: root, LANG: 'C'};
    for (const [file, n, label] of [
      ['stagingCredentialCheck.cases.mjs', 19, 'credentials'],
      ['stagingService.cases.mjs', 16, 'service']
    ]) {
      const child = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], {
        cwd, env, timeout: 120000, killSignal: 'SIGKILL', encoding: 'utf8', maxBuffer: 1048576,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      check(child.status === 0 && !child.error && complete(child.stdout, n), label);
      const names = label === 'service' ? ['Linux sends real SIGTERM', 'Linux sends real SIGINT'] :
        ['Linux directory and file permissions', 'Linux rejects a second hard link', 'Linux rejects a symbolic link'];
      for (const title of names) check(child.stdout.split(/\r?\n/).some(line =>
        /^ok \d+ - /.test(line) && line.includes(title)), label);
    }
  } finally {
    rmSync(root, {recursive: true, force: true, maxRetries: 3});
  }
}

export async function guest(check, cases, complete, pins, parts, nonce) {
  try {
    const {networkInterfaces} = await import('node:os');
    const {readFileSync} = await import('node:fs');
    const read = file => readFileSync(file, 'utf8');
    if (!check({
      platform: process.platform, uid: process.getuid(), gid: process.getgid(),
      version: process.versions.node, addresses: Object.values(networkInterfaces()).flat(),
      status: read('/proc/self/status'), mounts: read('/proc/self/mountinfo')
    })) throw new Error('isolation');
    if (parts) await cases(pins, parts, complete);
    console.log('WH338 ' + nonce + (parts ? ' 19 16 cleaned' : ' isolated'));
  } catch (e) {
    const code = ['isolation', 'inventory', 'credentials', 'service'].includes(e?.message) ? e.message : 'runtime';
    console.log('WH338 ' + nonce + ' refused ' + code);
    process.exitCode = 1;
  }
}
