import {createHash} from 'node:crypto';
import {lstatSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isolation, completeSuite, runCases, guest} from './stagingLinuxGuest.mjs';

// Full approved inventory. Normalize CRLF from Git for Windows. Never enumerate a source directory.
export const pins = Object.freeze(
{
  "backend/src/app.js": "043df5aeb779e2655d3ad2870d2c93d2bffe96268c1a24c243e4959c1a44ccc5",
  "backend/src/config/db.js": "951bc098def27829fa0aca2bc902cc4af8491c4f74dcb654bd591eb4a3ef4fa2",
  "backend/src/config/stagingHealth.js": "735186be17c7b6c15ded53a0049a8c4b551ff5888c80e3e030c8a1092753d2ce",
  "backend/src/config/stagingIndexPlan.json": "e64544221338b14da18f4178a0b2fbcb88034b382e9ba6d703f3fc359d4876aa",
  "backend/src/config/stagingIndexes.js": "999c45881b21c8076ac03df055e94acb1fd0eff176fc74c12bed6939fd4aee08",
  "backend/src/config/stagingPolicy.js": "5096a60efa83abb347a03f104448f745d9052604d4b8038be4c3e2a21c32032f",
  "backend/src/config/startup.js": "185c404490a7d55b142e92318a60d54575de44246925add6f1847cbb953af654",
  "backend/src/server.js": "06213c67858fdd2bac132a76b48da0fcce71dc5e88c2cb7ef598bcbf50e35070",
  "backend/src/utils/bookingApi.js": "80794c2a557929ba71613039b61fe41fb2da403947c21e39a5487ce524db7b39",
  "scripts/backendConfigurationFixture.mjs": "cf69a57819ee06c52a58b5e489d0ce58ced6e53ad2f09a749f6f8aeeb144dcc8",
  "scripts/stagingCredentialCheck.cases.mjs": "28d5bfbf4d7c6265284cd96e1ea22eea2ebc9e496d7cf74e82b35a086f4189f8",
  "scripts/stagingHost.example.json": "bccd2a4c4d884d01c632093da9d87cc46bffc701f1433d5e0afdf370ab9996ff",
  "scripts/stagingHost.mjs": "b5f090afeba9b408d97e26730b706e14780fe808045774e6ff0cfb3f2aca4b93",
  "scripts/stagingService.cases.mjs": "e410705b4dede9062aa9461f796bd8d8914d391fe5af882ab510484d15ce864a",
  "scripts/stagingService.mjs": "90a0f67a1dde292a0d21d9ad89c2487e1a10922c06da931270b67909e3df5b25",
  "scripts/stagingServiceChild.mjs": "e57eac89cd148cbbf19a7e6b4b516094b4c59d288cdd685a4296a3fa6d2a8a00",
  "scripts/watthood-stage-check.service": "c926c21840eb0d7c772dd1712ae9eb311ae1c721c6fc728a0c1f528f47882f15",
  "scripts/watthood-stage-rehearsal.service": "c7e26f6e5362976261daff152d6b844aa6e0333114f2fa0237757fb21f6cd08c"
});
export const fallback = 'node:24.24.0-bookworm-slim';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const validId = id => typeof id === 'string' && /^sha256:[a-f0-9]{64}$/.test(id);
export function collect(root) {
  return Object.entries(pins).map(([name, expected]) => {
    const bits = name.split('/');
    let path = root;
    for (const [i, bit] of bits.entries()) {
      path = join(path, bit);
      const stat = lstatSync(path);
      const file = i === bits.length - 1;
      if (stat.isSymbolicLink() || (file ? !stat.isFile() || stat.nlink !== 1 || stat.size > 524288 : !stat.isDirectory())) {
        throw new Error('Unverified input');
      }
    }
    const bytes = Buffer.from(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'));
    if (sha(bytes) !== expected) throw new Error('Unverified input');
    return bytes.toString('base64');
  });
}

export function allowedImage(image) {
  const config = image?.Config;
  const vars = config?.Env;
  if (image?.Os !== 'linux' || !validId(image?.Id) || !Array.isArray(vars) ||
      !image.RepoDigests?.some(s => /^(?:(?:docker\.io\/)?library\/)?node@sha256:[a-f0-9]{64}$/.test(s)) ||
      !image.RepoTags?.some(s => /^(?:(?:docker\.io\/)?library\/)?node:[\w.-]+$/.test(s)) ||
      Object.keys(config.Volumes ?? {}).length || config.Healthcheck ||
      vars.some(s => /^(?:NODE_OPTIONS|NODE_PATH|LD_PRELOAD|LD_LIBRARY_PATH)=/.test(s))) return false;
  const versions = vars.filter(s => s.startsWith('NODE_VERSION='));
  return versions.length === 1 && /^NODE_VERSION=(?:24\.(?:1[2-9]|[2-9]\d)|26\.\d{1,2})\.\d+$/.test(versions[0]);
}

export function dockerHosts(platform) {
  if (platform === 'win32') return ['npipe:////./pipe/dockerDesktopLinuxEngine', 'npipe:////./pipe/docker_engine'];
  if (platform === 'linux') return ['unix:///var/run/docker.sock'];
  throw new Error('Unsupported Docker platform');
}
export function command(image, nonce) {
  if (!validId(image) || !/^[a-f0-9]{24}$/.test(nonce)) throw new Error('Invalid Docker reference');
  return ['run', '--rm', '--interactive', '--pull=never', '--name=watthood-338-' + nonce,
    '--network=none', '--read-only', '--user=1000:1000', '--cap-drop=ALL',
    '--security-opt=no-new-privileges=true', '--tmpfs=/tmp:rw,nosuid,nodev,noexec,size=64m,mode=1777',
    '--pids-limit=128', '--memory=512m', '--log-driver=none', '--workdir=/tmp',
    '--entrypoint=/usr/local/bin/node', image, '--input-type=module', '-'];
}
export function program(nonce, payload = null) {
  // No evaluated user strings. The input files travel as base64 on stdin only after the empty probe.
  if (!/^[a-f0-9]{24}$/.test(nonce)) throw new Error('Invalid nonce');
  const fns = [guest, isolation, runCases, completeSuite].map(fn => fn.toString()).join('\n');
  return Buffer.from(fns + '\nawait guest(isolation,runCases,completeSuite,' +
    [payload ? pins : {}, payload, nonce].map(value => JSON.stringify(value)).join(',') + ');\n');
}
export function result(output, nonce, tests) {
  return output.status === 0 && !output.error && !output.signal &&
    output.stdout?.replaceAll('\r\n', '\n') === 'WH338 ' + nonce + (tests ? ' 19 16 cleaned\n' : ' isolated\n');
}
