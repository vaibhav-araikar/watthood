import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { sessionReviewFixture } from '../scripts/sessionReviewFixture.mjs';
import { inputLimit, parseResponse, responseHash, responseReceipt, sanitizeCaseImage,
  verifyResponseContent } from '../src/utils/disputeEvidence.js';
import { DisputeResponse, DisputeInvitation, DisputeEvidenceAccess } from '../src/models/disputeEvidence.model.js';
import { submitTestResponse, inviteTestRespondent, getTestResponseWindow,
  listTestResponses, inspectTestResponse } from '../src/services/disputeLifecycle.service.js';

const { booking, session, host } = sessionReviewFixture();
const body = { text: 'Observed meter reading', revision: 3, requestId: '1'.repeat(32) };
const base = { actorId: host.userId, loginId: session._id, caseId: booking._id, revision: 3 };
const record = { ...base, ...body, side: 'reporter', contentHash: responseHash(body.text, null) };
const create = (width = 120, height = 90) => sharp({ create: { width, height, channels: 3, background: '#38e88a' } });
const png = async () => ({ contentType: 'image/png', bytes: await create().png().toBuffer() });
const badFile = file => assert.rejects(sanitizeCaseImage(file), { status: 400 });
const bad = extra => assert.throws(() => parseResponse({ ...body, ...extra }), { status: 400 });

test('Normalize participant text before comparison', () => {
  assert.deepEqual(parseResponse({ ...body, text: ' Cafe\u0301\r\nMeter  ' }), { ...body, text: 'Café\nMeter' });
});
test('Reject actor, invitation, file and financial overrides', () => {
  for (const field of ['actorId','side','caseId','invitationId','bytes','url','refundPaise','status']) bad({ [field]: 1 });
});
test('Validate response revision and retry key', () => {
  for (const revision of [0, -1, 1.1, '1', Number.MAX_SAFE_INTEGER + 1]) bad({ revision });
  for (const requestId of [null, [], 'A'.repeat(32), 'b'.repeat(31)]) bad({ requestId });
});
test('Require visible, bounded response text', () => {
  for (const text of [null, [], ' ', '\u200B', 'test\u202E', 'x'.repeat(1001)]) bad({ text });
  assert.equal(parseResponse({ ...body, text: '🔋'.repeat(1000) }).text.length, 2000);
});
test('Permit a response without an attachment', async () => {
  assert.equal(await sanitizeCaseImage(null), null);
  verifyResponseContent(record);
});
test('Require one binary file within the input budget', async () => {
  for (const bytes of [Buffer.alloc(0), 'data:image/png;base64,', new Uint8Array(60), Buffer.alloc(inputLimit + 1)]) {
    await badFile({ contentType: 'image/png', bytes });
  }
});
test('Reject incompatible image type declarations and SVG', async () => {
  const file = await png();
  await badFile({ ...file, contentType: 'image/jpeg' });
  await badFile({ ...file, contentType: 'image/svg+xml' });
  await badFile({ contentType: 'image/png', bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
});
test('Reject truncated images and unexpected PNG trailer data', async () => {
  const file = await png();
  await badFile({ ...file, bytes: file.bytes.subarray(0, -4) });
  await badFile({ ...file, bytes: Buffer.concat([file.bytes, Buffer.from('extra')]) });
  await badFile({ contentType: 'image/jpeg', bytes: Buffer.from('ffd8000000000000000000ffd9', 'hex') });
});
test('Reject PNG animation markers', async () => {
  const file = await png();
  const block = Buffer.alloc(12);
  block.write('acTL', 4);
  await badFile({ ...file, bytes: Buffer.concat([file.bytes.subarray(0, 33), block, file.bytes.subarray(33)]) });
});
test('Reject excessive image dimensions', async () => {
  await badFile({ contentType: 'image/png', bytes: await create(8193, 1).png().toBuffer() });
});
test('Re-encode, resize and strip image metadata', async () => {
  const bytes = await create(2400, 1200).withMetadata().png().toBuffer();
  const image = await sanitizeCaseImage({ contentType: 'image/png', bytes, filename: 'private.png' });
  const info = await sharp(image.bytes).metadata();
  assert.equal(info.format, 'jpeg');
  assert.equal(info.width, 1800);
  assert.equal(info.height, 900);
  assert.ok(!info.exif && !info.xmp && !info.icc);
  assert.deepEqual(Object.keys(image).sort(), ['bytes','imageHash']);
});
test('Accept JPEG and apply orientation without retaining EXIF', async () => {
  const bytes = await create().withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const image = await sanitizeCaseImage({ contentType: 'image/jpeg', bytes });
  const info = await sharp(image.bytes).metadata();
  assert.deepEqual([info.width, info.height], [90, 120]);
  assert.equal(info.exif, undefined);
});
test('Detect changed text, altered images and missing attachments', async () => {
  const image = await sanitizeCaseImage(await png());
  const row = { ...record, ...image, contentHash: responseHash(body.text, image.imageHash) };
  verifyResponseContent(row);
  for (const patch of [{ text: 'Other' }, { bytes: null }, { bytes: Buffer.from('different') }, { imageHash: null }]) {
    assert.throws(() => verifyResponseContent({ ...row, ...patch }), { status: 409 });
  }
});
test('Keep private fields out of response receipts and serialization', async () => {
  const doc = new DisputeResponse({ ...record, createdAt: new Date() });
  await doc.validate();
  assert.deepEqual(Object.keys(responseReceipt(doc)).sort(), ['createdAt','hasImage','id']);
  assert.deepEqual(doc.toJSON(), {});
  assert.deepEqual(doc.toObject(), {});
  for (const field of ['bytes','text','contentHash','imageHash','requestId']) {
    assert.equal(DisputeResponse.schema.path(field).options.select, false);
  }
});
test('Require an invitation reference only on respondent entries', async () => {
  await assert.rejects(new DisputeResponse({ ...record, side: 'respondent' }).validate(), { name: 'ValidationError' });
  await assert.rejects(new DisputeResponse({ ...record, invitationId: host._id }).validate(), { name: 'ValidationError' });
  await new DisputeResponse({ ...record, side: 'respondent', invitationId: host._id }).validate();
});
test('Reject inconsistent content digests before persistence', async () => {
  await assert.rejects(new DisputeResponse({ ...record, contentHash: '0'.repeat(64) }).validate(), { name: 'ValidationError' });
});
test('Prevent ordinary edits and deletions of evidence, grants and access records', async () => {
  for (const model of [DisputeResponse, DisputeInvitation, DisputeEvidenceAccess]) {
    await assert.rejects(model.updateOne({}, {}), /append-only/);
    await assert.rejects(model.deleteMany({}), /append-only/);
  }
});
test('Deny evidence operations without an isolated database', async () => {
  for (const work of [submitTestResponse, inviteTestRespondent, getTestResponseWindow, listTestResponses, inspectTestResponse]) {
    await assert.rejects(work({}, booking._id, body), { status: 503 });
  }
});
