import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { basename, resolve } from 'node:path';
import { readdir } from 'node:fs/promises';

const outDir = resolve(process.argv[2] ?? '.');
if (!/^WattHood-AnalyticsUI-[a-f0-9-]{36}$/i.test(basename(outDir)) || (await readdir(outDir)).length) {
  throw new Error('Expected an empty analytics preview directory');
}
await build({
  configFile: false, envDir: false, publicDir: false, envPrefix: 'WH_DASHBOARD_NO_PUBLIC_ENV_',
  root: fileURLToPath(new URL('../src/analytics/', import.meta.url)),
  build: { outDir, emptyOutDir: false, sourcemap: false }
});
