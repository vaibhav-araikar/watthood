import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { intakeError } from './disputeIntake.js';
import { normalizeFinding } from './disputeLifecycle.js';

export const responseLimit = 5;
export const inputLimit = 3 * 1024 * 1024;
export const storedLimit = 2 * 1024 * 1024;
const maxPixels = 12000000;
const png = Buffer.from('89504e470d0a1a0a', 'hex');
const invalid = () => { throw intakeError(400); };
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function parseResponse(body) {
  const keys = ['requestId', 'revision', 'text'];
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(body)) ||
      Reflect.ownKeys(body).length !== keys.length || !keys.every(k => Object.hasOwn(body, k)) ||
      typeof body.requestId !== 'string' || !/^[a-f0-9]{32}$/.test(body.requestId) ||
      !Number.isSafeInteger(body.revision) || body.revision < 1) invalid();
  return { requestId: body.requestId, revision: body.revision, text: normalizeFinding(body.text) };
}

// Reject animated PNGs even on builds whose PNG decoder only exposes frame one.
function checkPng(data) {
  for (let start = 8; start + 12 <= data.length;) {
    const n = data.readUInt32BE(start);
    const type = data.toString('latin1', start + 4, start + 8);
    start += n + 12;
    if (start > data.length || ['acTL','fcTL','fdAT'].includes(type)) invalid();
    if (type === 'IEND') {
      if (start !== data.length || n !== 0) invalid();
      return;
    }
  }
  invalid();
}

// A file is a server-side pair of declared media type and binary bytes.
// Never retain the original file, metadata, paths or client file name.
export async function sanitizeCaseImage(file) {
  if (file === null) return null;
  if (!file || typeof file !== 'object' || !Buffer.isBuffer(file.bytes) ||
      file.bytes.length < 12 || file.bytes.length > inputLimit ||
      !['image/jpeg', 'image/png'].includes(file.contentType)) invalid();
  const data = Buffer.from(file.bytes);
  const format = file.contentType === 'image/png' ? 'png' : 'jpeg';
  if (format === 'png') {
    if (!data.subarray(0, 8).equals(png)) invalid();
    checkPng(data);
  } else if (data.readUInt16BE(0) !== 0xffd8 || data.readUInt16BE(data.length - 2) !== 0xffd9) invalid();
  try {
    const image = sharp(data, { failOn: 'warning', limitInputPixels: maxPixels, sequentialRead: true });
    const meta = await image.metadata();
    if (meta.format !== format || (meta.pages ?? 1) !== 1 ||
        !meta.width || !meta.height || Math.max(meta.width, meta.height) > 8192 ||
        meta.width * meta.height > maxPixels) invalid();
    const bytes = await image.rotate().flatten({ background: '#ffffff' })
      .resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 86 }).toBuffer();
    if (!bytes.length || bytes.length > storedLimit) invalid();
    return { bytes, imageHash: digest(bytes) };
  } catch { invalid(); }
}

export function responseHash(text, imageHash) {
  return digest(JSON.stringify([text, imageHash ?? null]));
}
export function verifyResponseContent(row) {
  const image = row.imageHash != null;
  if (typeof row.text !== 'string' || image !== (row.bytes != null) ||
      (image && (!Buffer.isBuffer(row.bytes) || row.bytes.length > storedLimit ||
        digest(row.bytes) !== row.imageHash)) || responseHash(row.text, row.imageHash) !== row.contentHash) {
    throw intakeError(409);
  }
}

export function responseReceipt(row) {
  return { id: String(row._id), hasImage: row.imageHash != null, createdAt: row.createdAt.toISOString() };
}
