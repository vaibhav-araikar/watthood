import { validCaseId, intakeError } from './disputeIntake.js';
import { inputLimit, parseResponse } from './disputeEvidence.js';

export const jsonLimit = 16 * 1024;
const encodedLimit = 4 * Math.ceil(inputLimit / 3);
export const uploadLimit = jsonLimit + encodedLimit;
export const writeLimit = 24;
export const responseWriteLimit = 8;

export function disputeApiEnabled(env, name) {
  return env?.NODE_ENV === 'test' && env.DISPUTES_TEST_ENABLED === 'true' &&
    env.DISPUTES_API_TEST_ENABLED === 'true' && typeof name === 'string' &&
    /^wh_test_disputes_[a-f0-9]{20}$/.test(name);
}

export function localDisputeRequest(socket, headers, method) {
  if (socket.localAddress !== '127.0.0.1' || socket.remoteAddress !== '127.0.0.1' ||
      !Number.isInteger(socket.localPort) || socket.localPort < 1 || socket.localPort > 65535) return false;
  const host = '127.0.0.1:' + socket.localPort;
  if (headers.host !== host || headers['x-watthood-dispute'] !== '1' ||
      (headers['sec-fetch-site'] !== undefined && headers['sec-fetch-site'] !== 'same-origin')) return false;
  return headers.origin === 'http://' + host || (method === 'GET' && headers.origin === undefined);
}

export function disputeId(value) {
  if (typeof value !== 'string' || !validCaseId(value)) throw intakeError(400);
  return value.toLowerCase();
}

function exact(value, keys) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) {
    throw intakeError(400);
  }
}

export function revisionOnly(body) {
  exact(body, ['revision']);
  if (!Number.isSafeInteger(body.revision) || body.revision < 1) throw intakeError(400);
  return body.revision;
}

// Decode only after authentication and transport limits. Actual image verification
// and re-encoding happen in the service after the case participant check.
export function splitResponse(body) {
  if (!body || !Object.hasOwn(body, 'image')) return { input: parseResponse(body), file: null };
  exact(body, ['requestId', 'revision', 'text', 'image']);
  const { image, ...fields } = body;
  const input = parseResponse(fields);
  exact(image, ['contentType', 'base64']);
  const { contentType, base64 } = image;
  if (!['image/jpeg', 'image/png'].includes(contentType)) throw intakeError(415);
  if (typeof base64 !== 'string' || !base64.length || base64.length % 4) throw intakeError(400);
  if (base64.length > encodedLimit) throw intakeError(413);
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > inputLimit) throw intakeError(413);
  if (bytes.toString('base64') !== base64) throw intakeError(400);
  return { input, file: { contentType, bytes } };
}

export function inspectionView(row) {
  const { id, createdAt, side, text, hasImage, image } = row;
  if (hasImage !== Boolean(image) || (image && (image.contentType !== 'image/jpeg' ||
      !Buffer.isBuffer(image.bytes)))) throw intakeError(503);
  return { id, createdAt, side, text, hasImage,
    image: image ? { contentType: 'image/jpeg', base64: image.bytes.toString('base64') } : null };
}

const messages = new Map([
  [400, 'Invalid case request.'], [401, 'Authentication required.'], [403, 'Request denied.'],
  [404, 'Resource unavailable.'], [409, 'Case changed or action unavailable.'],
  [413, 'Request too large.'], [415, 'Unsupported media type.'], [429, 'Too many requests.'],
  [500, 'Request failed.'], [503, 'Cases unavailable.']
]);
export function disputeError(error) {
  const status = messages.has(error?.status) ? error.status : 500;
  return { status, body: { success: false, message: messages.get(status) } };
}
