import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { TextDecoder } from 'node:util';

export const MAX_EVENT_BYTES = 4096;
const identifier = /^[a-f0-9]{32}$/;
const keys = ['account', 'amountPaise', 'currency', 'eventId', 'mode', 'orderId', 'paymentId', 'provider', 'type'];
const types = ['authorized', 'captured'];

export function paymentCheck(ok, status = 409) {
  if (!ok) throw Object.assign(new Error('Test payment request rejected'), { status });
}

export function checkSimulatorConfig(account, secret) {
  paymentCheck(typeof account === 'string' && /^test_[a-z0-9]{8,32}$/.test(account) &&
    Buffer.isBuffer(secret) && secret.length >= 32, 503);
}

// Pure fake adapter. The same operation must always resolve to the same order.
export function simulateOrder(account, attempt) {
  paymentCheck(typeof account === 'string' && /^test_[a-z0-9]{8,32}$/.test(account) &&
    attempt?.mode === 'test' && attempt.provider === 'fake' && attempt.currency === 'INR' &&
    typeof attempt.operationId === 'string' && identifier.test(attempt.operationId) &&
    Number.isSafeInteger(attempt.amountPaise) && attempt.amountPaise > 0);
  const orderId = createHash('sha256').update(account + '/' + attempt.operationId).digest('hex').slice(0, 32);
  return { account, orderId, amountPaise: attempt.amountPaise, currency: 'INR', mode: 'test', provider: 'fake' };
}

// The simulator signs its own compact JSON wire format. No provider SDK or real credentials.
export function verifySimulatedEvent(raw, signature, account, secret) {
  checkSimulatorConfig(account, secret);
  paymentCheck(Buffer.isBuffer(raw) && raw.length > 0, 400);
  paymentCheck(raw.length <= MAX_EVENT_BYTES, 413);
  paymentCheck(typeof signature === 'string' && /^[a-f0-9]{64}$/.test(signature), 401);
  const expected = createHmac('sha256', secret).update(raw).digest();
  paymentCheck(timingSafeEqual(expected, Buffer.from(signature, 'hex')), 401);
  let event;
  try { event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); }
  catch { paymentCheck(false, 400); }
  // Reject duplicate keys, extra fields, ambiguous numbers and noncompact test payloads.
  paymentCheck(event && typeof event === 'object' && !Array.isArray(event) &&
    Buffer.from(JSON.stringify(event)).equals(raw) &&
    Object.keys(event).sort().join('|') === keys.join('|') && Object.keys(event).length === keys.length &&
    event.mode === 'test' && event.provider === 'fake' && event.account === account &&
    event.currency === 'INR' && types.includes(event.type) &&
    Number.isSafeInteger(event.amountPaise) && event.amountPaise > 0 &&
    [event.eventId, event.orderId, event.paymentId].every(x => typeof x === 'string' && identifier.test(x)), 400);
  return { ...event, digest: createHash('sha256').update(raw).digest('hex') };
}
