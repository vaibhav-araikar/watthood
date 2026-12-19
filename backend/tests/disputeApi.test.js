import test from 'node:test';
import assert from 'node:assert/strict';
import {
  disputeApiEnabled, localDisputeRequest, disputeId, revisionOnly, splitResponse, inspectionView,
  disputeError, jsonLimit, uploadLimit
} from '../src/utils/disputeApi.js';
import { inputLimit } from '../src/utils/disputeEvidence.js';
import { createControlledDisputeApp } from '../src/routes/dispute.routes.js';

const env = { NODE_ENV: 'test', DISPUTES_TEST_ENABLED: 'true', DISPUTES_API_TEST_ENABLED: 'true' };
const name = 'wh_test_disputes_' + 'a'.repeat(20);
const socket = { localAddress: '127.0.0.1', remoteAddress: '127.0.0.1', localPort: 5001 };
const headers = { host: '127.0.0.1:5001', origin: 'http://127.0.0.1:5001', 'x-watthood-dispute': '1' };
const input = { requestId: 'a'.repeat(32), revision: 3, text: 'Clarification' };
const image = { contentType: 'image/png', base64: 'AQI=' };
const status = code => error => error.status === code;

test('Dispute HTTP requires both switches and test mode', () => {
  assert.equal(disputeApiEnabled(env, name), true);
  for (const k of Object.keys(env)) assert.equal(disputeApiEnabled({ ...env, [k]: 'false' }, name), false);
  assert.equal(disputeApiEnabled({ ...env, NODE_ENV: 'production' }, name), false);
});
test('Dispute HTTP requires an exact temporary database name', () => {
  for (const db of ['watthood_dev', undefined, name + '0', name.slice(1), name.toUpperCase()]) {
    assert.equal(disputeApiEnabled(env, db), false);
  }
});
test('Dispute app refuses disconnected startup', async () => {
  await assert.rejects(createControlledDisputeApp(), status(503));
});
test('Dispute transport checks both socket addresses and port', () => {
  assert.equal(localDisputeRequest(socket, headers, 'POST'), true);
  for (const change of [{ localAddress: '0.0.0.0' }, { remoteAddress: '192.0.2.8' }, { localPort: 0 },
    { localPort: 65536 }, { localPort: 5000 }]) {
    assert.equal(localDisputeRequest({ ...socket, ...change }, headers, 'POST'), false);
  }
});
test('Dispute transport rejects foreign hosts, origins, fetch sites and missing marker', () => {
  for (const change of [{ host: 'localhost:5001' }, { origin: 'null' }, { 'sec-fetch-site': 'same-site' },
    { 'x-watthood-dispute': undefined }, { origin: 'http://127.0.0.1:5002' }]) {
    assert.equal(localDisputeRequest(socket, { ...headers, ...change }, 'GET'), false);
  }
});
test('Only reads may omit Origin', () => {
  const read = { ...headers, origin: undefined };
  assert.equal(localDisputeRequest(socket, read, 'GET'), true);
  assert.equal(localDisputeRequest(socket, read, 'POST'), false);
});
test('Case and response path IDs only accept hexadecimal strings', () => {
  assert.equal(disputeId('A'.repeat(24)), 'a'.repeat(24));
  for (const v of ['1', '', 'g'.repeat(24), ['a'.repeat(24)], { $ne: 1 }]) assert.throws(() => disputeId(v), status(400));
});
test('Inspection and invitation require exactly one positive integer revision', () => {
  assert.equal(revisionOnly({ revision: 1 }), 1);
  for (const v of [null, [], {}, { revision: 1, actorId: 4 }, { revision: '1' }, { revision: 0 },
    { revision: 1.5 }, { revision: 2 ** 53 }]) assert.throws(() => revisionOnly(v), status(400));
});
test('Text response preserves normalization and has no attachment', () => {
  assert.deepEqual(splitResponse({ ...input, text: ' Clarification ' }), { input, file: null });
});
test('Image transport yields a separate binary buffer for service validation', () => {
  const data = splitResponse({ ...input, image });
  assert.deepEqual(data.input, input);
  assert.deepEqual(data.file, { contentType: 'image/png', bytes: Buffer.from([1, 2]) });
});
test('Response transport rejects extra fields, filenames and malformed records', () => {
  for (const v of [null, { ...input, userId: 'a' }, { ...input, image, actorId: 'b' },
    { ...input, image: null }, { ...input, image: { ...image, name: 'private' } }]) {
    assert.throws(() => splitResponse(v), status(400));
  }
});
test('Only JPEG and PNG declarations reach the image service', () => {
  for (const contentType of ['image/webp', 'image/svg+xml', 'text/html', null]) {
    assert.throws(() => splitResponse({ ...input, image: { ...image, contentType } }), status(415));
  }
});
test('Reject unpadded, invalid, noncanonical and URL-prefixed Base64', () => {
  for (const base64 of ['', 'AQI', 'AQJ=', '!!!!', 'AQI=    ', 'data:image/png;base64,AQI=', 4]) {
    assert.throws(() => splitResponse({ ...input, image: { ...image, base64 } }), status(400));
  }
});
test('Encoded upload ceiling matches the existing 3 MiB input limit', () => {
  const base64 = Buffer.alloc(inputLimit).toString('base64');
  assert.equal(uploadLimit, jsonLimit + base64.length);
  assert.equal(splitResponse({ ...input, image: { ...image, base64 } }).file.bytes.length, inputLimit);
  assert.throws(() => splitResponse({ ...input, image: { ...image, base64: base64 + 'AAAA' } }), status(413));
});
test('Private inspection only returns allowlisted fields and JPEG bytes', () => {
  const row = { id: 'a', side: 'reporter', createdAt: 'now', text: 'private', hasImage: true };
  const data = inspectionView({ ...row, loginId: 'hidden', actorId: 'hidden', contentHash: 'hidden',
    image: { contentType: 'image/jpeg', bytes: Buffer.from([1, 2]), name: 'hidden' } });
  assert.deepEqual(data, { ...row, image: { contentType: 'image/jpeg', base64: 'AQI=' } });
});
test('Reject inconsistent private image metadata', () => {
  assert.throws(() => inspectionView({ hasImage: true, image: null }), status(503));
  assert.throws(() => inspectionView({ hasImage: true, image: { contentType: 'image/png' } }), status(503));
});
test('Dispute errors never echo raw exceptions or evidence', () => {
  for (const code of [400,401,403,404,409,413,415,429,500,503,502]) {
    const result = disputeError({ status: code, message: 'private text', stack: 'private trace' });
    assert.equal(result.status, code === 502 ? 500 : code);
    assert.equal(result.body.success, false);
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
});
