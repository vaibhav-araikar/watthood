import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { basename, resolve } from 'node:path';
import { readdir } from 'node:fs/promises';

const outDir = resolve(process.argv[2] ?? '.');
if (!/^WattHood-Disputes-[a-f0-9-]{36}$/i.test(basename(outDir)) || (await readdir(outDir)).length) {
  throw new Error('Expected a new empty dispute preview folder');
}
await build({
  configFile: false, envDir: false, publicDir: false,
  root: fileURLToPath(new URL('../src/pages/disputes/', import.meta.url)),
  build: { outDir, emptyOutDir: false, sourcemap: false }
});
