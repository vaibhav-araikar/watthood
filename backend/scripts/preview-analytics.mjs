import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { resolve, basename } from 'node:path';
import { stat } from 'node:fs/promises';
import express from 'express';
import { analyticsPaths, requestStatus } from '../src/utils/adminAnalyticsApi.js';
import { parseReport } from '../../admin/src/analytics/analyticsDashboard.js';

const directory = resolve(process.argv[2] ?? '.');
const manual = process.argv[3] === '--browser';
const privateKey = randomBytes(32).toString('hex');
const workers = [];
let origin, server, stage = 'setup';
function start(surface) {
  const worker = new Worker(new URL('./analyticsDashboardWorker.mjs', import.meta.url), { workerData: surface });
  const done = new Promise(resolve => worker.once('exit', resolve));
  workers.push({ worker, done });
  return new Promise((resolve, reject) => {
    worker.once('error', () => reject(new Error('Worker failed')));
    worker.once('exit', () => reject(new Error('Worker exited')));
    worker.once('message', msg => {
      if (msg.failed) {
        stage = surface + ' ' + msg.failed;
        reject(new Error('Fixture setup failed'));
      } else resolve({ surface, ...msg });
    });
  });
}
try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(process.env.WATTHOOD_TEST_MONGO_URI, /^mongodb(\+srv)?:\/\//);
  assert.match(basename(directory), /^WattHood-AnalyticsUI-[a-f0-9-]{36}$/i);
  assert.ok((await stat(resolve(directory, 'index.html'))).isFile());
  stage = 'isolated workers';
  const endpoints = await Promise.all([start('operations'), start('finance')]);
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.enable('case sensitive routing');
  app.enable('strict routing');
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" });
    if (process.env.NODE_ENV !== 'test' || req.socket.remoteAddress !== '127.0.0.1' ||
        'http://' + req.headers.host !== origin || (req.headers.origin !== undefined && req.headers.origin !== origin)) {
      return res.sendStatus(403);
    }
    if (req.method !== 'GET' || req.originalUrl.includes('?')) return res.sendStatus(404);
    next();
  });
  // Only the disposable preview key reaches the browser. Admin tokens stay on the server.
  for (const { surface, port, token } of endpoints) {
    const path = analyticsPaths[surface];
    const target = 'http://127.0.0.1:' + port;
    app.get(path, async (req,res) => {
      const status = requestStatus(req,surface);
      if (status !== 200) return res.sendStatus(status);
      if (req.headers.authorization !== 'Bearer ' + privateKey) return res.sendStatus(401);
      const response = await fetch(target + path, { redirect: 'error', signal: AbortSignal.timeout(40000),
        headers: { Authorization: 'Bearer ' + token, 'X-WattHood-Analytics': '1', Origin: target } });
      if (response.status !== 200) {
        await response.body?.cancel();
        return res.sendStatus([401,403,404,409,429].includes(response.status) ? response.status : 503);
      }
      res.json({ success: true, data: parseReport(surface, await response.json()) });
    });
  }
  app.use(express.static(directory, { lastModified: false, etag: false, cacheControl: false, redirect: false }));
  app.use((_req,res) => res.sendStatus(404));
  app.use((_error,_req,res,_next) => res.sendStatus(503));
  server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  stage = 'assets';
  const html = await (await fetch(origin)).text();
  assert.match(html, /id="root"/);
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)];
  assert.ok(assets.length >= 2);
  for (const [,path] of assets) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    assert.ok(!(await response.text()).includes(privateKey));
  }
  for (const [surface,path] of Object.entries(analyticsPaths)) {
    stage = surface + ' preview';
    const headers = { 'X-WattHood-Analytics': '1', Authorization: 'Bearer ' + privateKey, Origin: origin };
    const check = async (status, changes = {}, suffix = '') => {
      const response = await fetch(origin + path + suffix, { headers: { ...headers, ...changes }, redirect: 'error' });
      assert.equal(response.status, status);
      assert.match(response.headers.get('cache-control'), /no-store/);
      const text = await response.text();
      assert.doesNotMatch(text,/whadm_|tokenHash|sessionId|email|testAnalyticsGrants/);
      if (status === 200) return parseReport(surface, JSON.parse(text));
    };
    await check(401, { Authorization: 'Bearer unknown' });
    await check(403, { Origin: 'https://example.invalid' });
    await check(404, {}, '?other=true');
    const data = await check(200);
    if (surface === 'finance') {
      assert.equal(data.paise.netCollected, 63420);
      assert.equal(data.paise.due, 18816);
    } else {
      assert.equal(data.bookings.total, 308);
      assert.equal(data.charging.completed, 215);
    }
    console.log('PASS: ' + surface + ' dashboard assets, private access and API totals');
  }
  if (manual) {
    stage = 'browser';
    console.log('Private preview link (do not share): ' + origin + '/#' + privateKey);
    console.log('Check both reports. Press Enter here when finished. Preview closes after 20 minutes.');
    const input = createInterface({ input: process.stdin, output: process.stdout });
    const timer = setTimeout(() => input.close(), 1200000);
    input.once('line', () => input.close());
    await once(input, 'close');
    clearTimeout(timer);
  }
} catch {
  console.error('FAIL: Analytics dashboard at ' + stage);
  process.exitCode = 1;
} finally {
  if (server?.listening) {
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await closed;
  }
  for (const { worker } of workers) worker.postMessage('close');
  const results = await Promise.all(workers.map(w => w.done));
  if (results.some(code => code !== 0)) process.exitCode = 1;
}
