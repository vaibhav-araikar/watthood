import test from 'node:test';
import assert from 'node:assert/strict';
import { productionBuildEnvironment } from '../scripts/build-production.mjs';

test('Production build overrides inherited development mode', () => {
  assert.equal(productionBuildEnvironment({ NODE_ENV: 'development' }).NODE_ENV, 'production');
});
test('Production build sets mode when absent', () => {
  assert.equal(productionBuildEnvironment({}).NODE_ENV, 'production');
});
test('Production build preserves other configuration without mutating caller', () => {
  const env = { NODE_ENV: 'test', VITE_API_BASE_URL: 'https://example.test/api', PATH: 'test-path' };
  assert.deepEqual(productionBuildEnvironment(env), { ...env, NODE_ENV: 'production' });
  assert.equal(env.NODE_ENV, 'test');
});
