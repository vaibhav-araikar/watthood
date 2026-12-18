import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHmac } from 'node:crypto';
import { createTestPaymentFlow } from '../src/services/paymentFlow.service.js';
import { PaymentCapture, PaymentCheckout, PaymentEvent } from '../src/models/paymentFlow.model.js';
import { simulateOrder, verifySimulatedEvent, MAX_EVENT_BYTES } from '../src/utils/paymentSimulator.js';

const account = 'test_demouser';
const secret = randomBytes(32);
const attempt = { operationId: 'a'.repeat(32), amountPaise: 123, currency: 'INR', mode: 'test', provider: 'fake' };
const order = simulateOrder(account, attempt);
const event = { ...order, eventId: 'b'.repeat(32), paymentId: 'c'.repeat(32), type: 'captured' };
const bytes = data => Buffer.from(JSON.stringify(data));
const sign = raw => createHmac('sha256', secret).update(raw).digest('hex');
const parse = raw => verifySimulatedEvent(raw, sign(raw), account, secret);
const rejects = code => error => error.status === code;

test('Simulator refuses to initialize outside a dedicated test connection', async () => {
  await assert.rejects(createTestPaymentFlow({ account, secret }), rejects(503));
});
test('Same test operation resolves to the same scoped order', () => {
  assert.deepEqual(simulateOrder(account, { ...attempt }), order);
  assert.notEqual(simulateOrder('test_abcdefgh', attempt).orderId, order.orderId);
  assert.notEqual(simulateOrder(account, { ...attempt, operationId: 'f'.repeat(32) }).orderId, order.orderId);
  assert.equal('operationId' in order, false);
});
test('Reject invalid or live orders', () => {
  for (const patch of [{ amountPaise: 0 }, { amountPaise: '123' }, { amountPaise: -1 }, { mode: 'live' },
    { currency: 'USD' }, { provider: 'other' }, { operationId: null }]) {
    assert.throws(() => simulateOrder(account, { ...attempt, ...patch }));
  }
});
test('Accept authentic compact simulator events and retain a digest', () => {
  for (const type of ['authorized', 'captured']) {
    const { digest, ...result } = parse(bytes({ ...event, type }));
    assert.match(digest, /^[a-f0-9]{64}$/);
    assert.deepEqual(result, { ...event, type });
  }
});
test('Check exact bytes before attempting to parse JSON', () => {
  const raw = bytes(event);
  for (const s of [null, '', '00', 'z'.repeat(64), '0'.repeat(64), [sign(raw)]]) {
    assert.throws(() => verifySimulatedEvent(raw, s, account, secret), rejects(401));
  }
  assert.throws(() => verifySimulatedEvent(Buffer.from('{'), sign(raw), account, secret), rejects(401));
  assert.throws(() => verifySimulatedEvent(bytes({ ...event, amountPaise: 456 }), sign(raw), account, secret), rejects(401));
  assert.throws(() => verifySimulatedEvent(raw, sign(raw), account, randomBytes(32)), rejects(401));
});
test('Reject weak test config and oversized or parsed bodies', () => {
  assert.throws(() => verifySimulatedEvent(bytes(event), '', account, Buffer.alloc(1)), rejects(503));
  assert.throws(() => verifySimulatedEvent(event, '', account, secret), rejects(400));
  assert.throws(() => parse(Buffer.alloc(MAX_EVENT_BYTES + 1)), rejects(413));
});
test('Reject invalid, duplicate-key and noncompact JSON even with a valid signature', () => {
  for (const raw of [Buffer.from('{'), Buffer.from([255]), bytes(null), bytes([]),
    Buffer.from(' ' + JSON.stringify(event)), Buffer.from('{"type":"captured",' + JSON.stringify(event).slice(1))]) {
    assert.throws(() => parse(raw), rejects(400));
  }
});
test('Reject unexpected event fields, identities, currencies and amounts', () => {
  for (const patch of [{ account: 'test_abcdefgh' }, { provider: 'other' }, { mode: 'live' },
    { eventId: undefined }, { paymentId: 'bad' }, { orderId: null }, { type: 'refunded' },
    { currency: 'USD' }, { amountPaise: 0 }, { amountPaise: 3.5 }, { amountPaise: '123' },
    { amountPaise: 2 ** 53 }, { token: 'secret' }]) {
    assert.throws(() => parse(bytes({ ...event, ...patch })), rejects(400));
  }
});
test('Capture posting validation requires equal positive amounts', async () => {
  const { type, ...base } = event;
  const data = { ...base, invoiceId: '1'.repeat(24), attemptId: '2'.repeat(24),
    clearingDebitPaise: 123, receivableCreditPaise: 123 };
  await new PaymentCapture(data).validate();
  await assert.rejects(new PaymentCapture({ ...data, clearingDebitPaise: 1 }).validate(), /balance/);
  await assert.rejects(PaymentCapture.updateOne({}, { $set: { amountPaise: 1 } }).exec(), /Append-only/);
});
test('Declare separate event, checkout and capture uniqueness keys', () => {
  for (const [model, fields] of [[PaymentEvent, ['account,eventId']],
    [PaymentCheckout, ['invoiceId', 'attemptId', 'account,orderId']],
    [PaymentCapture, ['invoiceId', 'account,paymentId', 'account,orderId']]]) {
    const keys = model.schema.indexes().filter(([, options]) => options.unique).map(([index]) => Object.keys(index).join(','));
    assert.deepEqual(keys, fields);
  }
});
