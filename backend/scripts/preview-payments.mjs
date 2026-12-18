import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline/promises';
import { basename, resolve } from 'node:path';
import { stat } from 'node:fs/promises';
import mongoose from 'mongoose';
import express from 'express';
import { createPaymentPreview } from './paymentPreviewData.mjs';
import { PaymentCapture } from '../src/models/paymentFlow.model.js';

const name = 'wh_test_pay_' + randomBytes(10).toString('hex');
const manual = process.argv[3] === '--browser';
const root = resolve(process.argv[2] ?? '.');
const roles = ['driver', 'host', 'finance'];
const tokens = new Map(roles.map(role => [role, randomBytes(32).toString('hex')]));
let created = false;
let server;
let stage = 'preview prerequisites';
try {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.match(basename(root), /^WattHood-Payments-[a-f0-9-]{36}$/i);
  assert.ok((await stat(resolve(root, 'index.html'))).isFile());
  const uri = process.env.WATTHOOD_TEST_MONGO_URI;
  assert.match(uri, /^mongodb(\+srv)?:\/\//);
  stage = 'isolated connection';
  await mongoose.connect(uri, { dbName: name, autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  assert.match(name, /^wh_test_pay_[a-f0-9]{20}$/);
  assert.equal(db.databaseName, name);
  assert.equal((await db.listCollections({}, { nameOnly: true }).toArray()).length, 0);
  created = true;
  stage = 'simulator fixtures';
  const preview = await createPaymentPreview();
  const app = express();
  app.disable('x-powered-by');
  let origin;
  let browserActive = false;
  let running = 0;
  let lastStatus;
  app.use((req, res, next) => {
    // Only report status codes. Never log role links, headers, or credentials.
    if (browserActive && req.method === 'POST' && req.path === '/preview/pay/WH-10524') {
      running++;
      res.once('close', () => {
        running--;
        lastStatus = res.writableFinished ? res.statusCode : 'interrupted';
        console.log('Driver payment request returned ' + lastStatus + '.');
        if (lastStatus === 200) console.log('Refresh host and finance, then press Enter to verify.');
      });
    }
    next();
  });
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy':
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'" });
    if ('http://' + req.get('host') !== origin || (req.get('origin') && req.get('origin') !== origin)) {
      return res.status(403).end();
    }
    next();
  });
  app.use('/preview', (req, res, next) => {
    const role = roles.find(r => req.get('authorization') === 'Bearer ' + tokens.get(r));
    if (!role) return res.status(401).end();
    res.locals.role = role;
    next();
  });
  app.get('/preview/history', async (req, res) => {
    res.json(await preview.history(res.locals.role));
  });
  app.post('/preview/pay/:id', async (req, res) => {
    if (req.get('origin') !== origin) return res.status(403).end();
    if (req.get('transfer-encoding') || Number(req.get('content-length') ?? 0) !== 0 ||
      Object.keys(req.query).length) return res.status(400).end();
    res.json(await preview.pay(res.locals.role, req.params.id));
  });
  app.use(express.static(root, { etag: false, lastModified: false }));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    res.status([400, 403, 404, 409].includes(err.status) ? err.status : 503).end();
  });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  const get = (role, path = 'history', options = {}) => fetch(origin + '/preview/' + path, {
    method: path === 'history' ? 'GET' : 'POST',
    headers: { authorization: 'Bearer ' + tokens.get(role), origin }, ...options
  });
  stage = 'HTTP role and mutation tests';
  assert.equal((await fetch(origin)).status, 200);
  assert.equal((await get('missing')).status, 401);
  for (const role of roles) {
    const view = await (await get(role)).json();
    assert.equal(view.role, role);
    assert.equal(view.rows.length, 5);
    assert.equal(view.rows[0].state, role === 'host' ? 'pending' : 'due');
    assert.equal(view.rows[2].refund, role === 'host' ? 4000 : 4200);
    assert.equal(view.rows[3].state, 'hold');
    assert.equal('payout' in view.rows[1], role === 'finance');
    assert.equal('fee' in view.rows[1], role !== 'host');
    assert.doesNotMatch(JSON.stringify(view), /driverId|invoiceId|hostId|token|paymentId|account|secret|operationId/i);
  }
  const target = 'pay/WH-10524';
  for (const role of ['finance','host']) assert.equal((await get(role, target)).status, 403);
  assert.equal((await get('driver', target, { headers: { origin: 'https://example.invalid' } })).status, 403);
  assert.equal((await get('driver', target, { body: '{"amount":1}' })).status, 400);
  assert.equal((await get('driver', 'pay/WH-00000')).status, 404);
  assert.equal(await PaymentCapture.countDocuments(), 4);
  console.log('PASS: Payment views, field isolation, origin and payment authorization checks');
  async function completion() {
    stage = 'payment capture count';
    const count = await PaymentCapture.countDocuments();
    if (manual && count === 4) {
      console.log('PENDING: 4 of 5 captures. Cedar Court (WH-10524) is still unpaid. Preview stays open.');
      if (running) console.log('A payment is in progress. Wait for the result before checking again.');
      else if (lastStatus === undefined) console.log('No payment request received. Open the full driver link including the # fragment.');
      else console.log('Last payment request: ' + lastStatus + '. Refresh the driver tab and check the invoice.');
      return false;
    }
    stage = 'capture count expected 5, received ' + count;
    assert.equal(count, 5);
    for (const role of roles) {
      const expected = role === 'host' ? 'earned' : 'paid';
      stage = role + ' history request';
      const response = await get(role);
      stage = role + ' history HTTP ' + response.status;
      assert.equal(response.status, 200);
      const view = await response.json();
      const row = view.rows.find(item => item.id === 'WH-10524');
      const actual = ['due','pending','paid','earned','settled','partial','hold','refunded'].includes(row?.state)
        ? row.state : 'missing or invalid';
      stage = role + ' WH-10524 expected ' + expected + ', received ' + actual;
      assert.equal(actual, expected);
      const total = view.rows.filter(item => role !== 'host' || item.state === 'earned')
        .reduce((sum, item) => sum + item.electricity + (role === 'host' ? 0 : item.fee + item.tax) - item.refund, 0);
      const expectedTotal = role === 'host' ? 53920 : 82236;
      stage = role + ' total expected ' + expectedTotal + ' paise, received ' + total;
      assert.equal(total, expectedTotal);
    }
    stage = 'final capture count';
    const finalCount = await PaymentCapture.countDocuments();
    stage = 'final capture count expected 5, received ' + finalCount;
    assert.equal(finalCount, 5);
    return true;
  }

  if (manual) {
    stage = 'browser acceptance';
    browserActive = true;
    console.log('Temporary local role links. Keep these private. No real funds or credentials.');
    for (const role of roles) console.log(role + '  ' + origin + '/#' + tokens.get(role));
    console.log('Open the full links in separate tabs. Driver > Cedar Court > Simulate payment > Confirm simulation.');
    const rl = createInterface({ input: process.stdin, output: process.stdout, crlfDelay: Infinity });
    let completed = false;
    let cancelled = false;
    rl.on('SIGINT', () => { cancelled = true; rl.close(); });
    const prompt = () => console.log('Press Enter to verify, or type Q and press Enter to cancel and clean up.');
    try {
      prompt();
      for await (const line of rl) {
        if (line.trim().toLowerCase() === 'q') { cancelled = true; break; }
        if (!line.trim() && await completion()) { completed = true; break; }
        prompt();
      }
    } finally { rl.close(); }
    if (!completed || cancelled) {
      process.exitCode = 2;
      console.log('CANCELLED: Browser verification incomplete. Cleaning up.');
    }
  } else {
    const responses = await Promise.all([get('driver', target), get('driver', target)]);
    for (const result of responses) {
      assert.equal(result.status, 200);
      assert.equal((await result.json()).rows[0].state, 'paid');
    }
    assert.equal((await get('driver', target)).status, 200);
    await completion();
  }
  if (process.exitCode !== 2) {
    console.log('PASS: One simulated capture and updated driver, host and finance balances');
  }
} catch (error) {
  console.error('FAIL: Payment preview at ' + stage + ' (' + (Number.isInteger(error.code) ? error.code : error.name) + ')');
  process.exitCode = 1;
} finally {
  if (server) {
    const closed = new Promise(resolveClose => server.close(resolveClose));
    server.closeAllConnections();
    await closed;
  }
  try {
    if (created) {
      const db = mongoose.connection.db;
      assert.match(name, /^wh_test_pay_[a-f0-9]{20}$/);
      assert.equal(db.databaseName, name);
      assert.equal(await db.dropDatabase(), true);
      console.log('PASS: Temporary payment preview database removed');
    }
  } catch {
    console.error('Cleanup failed. Inspect only ' + name);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
