import assert from 'node:assert/strict';
import { realpath, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const output = await realpath(process.argv[2]);
assert.equal(dirname(output),await realpath(tmpdir()));
assert.match(basename(output),/^WattHood-RecoveryUI-[0-9a-f]{32}$/);
assert.equal((await readdir(output)).length,0);
// Build the real routes and components with a relative API and no local .env files.
for (const key of Object.keys(process.env)) if (key.startsWith('VITE_')) delete process.env[key];
process.env.NODE_ENV = 'production';
process.env.VITE_API_BASE_URL = '/api/v1';
const { build } = await import('vite');
await build({ root:fileURLToPath(new URL('../',import.meta.url)),envDir:false,
  build:{outDir:output,emptyOutDir:false,sourcemap:false} });
