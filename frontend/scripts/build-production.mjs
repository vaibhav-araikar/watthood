import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function productionBuildEnvironment(environment = process.env) {
  return { ...environment, NODE_ENV: 'production' };
}

export function runProductionBuild({ environment = process.env, spawn = spawnSync, args = [] } = {}) {
  const require = createRequire(import.meta.url);
  const viteCli = join(dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
  const result = spawn(process.execPath, [viteCli, 'build', ...args], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: productionBuildEnvironment(environment),
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runProductionBuild({ args: process.argv.slice(2) });
}
