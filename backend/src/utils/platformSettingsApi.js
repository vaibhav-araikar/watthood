import { isDeepStrictEqual } from 'node:util';
import {
  settingsEnabled, SettingsError, parseSettingsChange, settingsValues, settingDefaults,
  reasonCodes, versionLimit, requireSetting
} from './platformSettings.js';

export const settingsPath = '/api/v1/admin/platform-settings';
export const bodyLimit = 1024;
export const readsPerMinute = 30;
export const editsPerMinute = 15;
export const settingsHttpEnabled = (env,dbName) =>
  env?.PLATFORM_SETTINGS_API_TEST_ENABLED === 'true' && settingsEnabled(env,dbName);

export function requestStatus(req) {
  if (req.originalUrl !== settingsPath || !['GET','PATCH'].includes(req.method)) return 404;
  const { localAddress,remoteAddress,localPort } = req.socket;
  const host = '127.0.0.1:'+localPort;
  const h = req.headers;
  for (const name of ['host','origin','authorization','x-watthood-settings','content-type','content-length']) {
    if (req.headersDistinct[name]?.length > 1) return 400;
  }
  if (localAddress !== '127.0.0.1' || remoteAddress !== '127.0.0.1' ||
      !Number.isInteger(localPort) || localPort < 1 || localPort > 65535 ||
      h.host !== host || h['x-watthood-settings'] !== '1' ||
      ((req.method === 'PATCH' || h.origin !== undefined) && h.origin !== 'http://'+host) ||
      (h['sec-fetch-site'] !== undefined && h['sec-fetch-site'] !== 'same-origin') ||
      Object.keys(h).some(k => k === 'forwarded' || k.startsWith('x-forwarded-'))) return 403;
  if (h['transfer-encoding'] !== undefined) return 400;
  if (h['content-encoding'] !== undefined) return 415;
  const size = h['content-length'];
  if (req.method === 'GET') return size === undefined || size === '0' ? 200 : 400;
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(h['content-type'] ?? '')) return 415;
  if (!/^[1-9][0-9]*$/.test(size ?? '')) return 400;
  return Number(size) > bodyLimit ? 413 : 200;
}

export function parseSettingsBody(bytes) {
  requireSetting(Buffer.isBuffer(bytes) && bytes.length > 0);
  requireSetting(bytes.length <= bodyLimit,413);
  try {
    const text = new TextDecoder('utf-8',{ fatal:true }).decode(bytes);
    // All names and string values use a small ASCII alphabet. No escapes are needed.
    requireSetting(!text.includes('\\'));
    const command = parseSettingsChange(JSON.parse(text));
    // Count the original keys before accepting JSON.parse's last value for duplicate names.
    const structure = text.replace(/"[^"]*"/g,'""');
    requireSetting((structure.match(/:/g) ?? []).length === 4 + Object.keys(command.changes).length);
    // Disallow rounded fractions, exponent notation and negative zero at the wire boundary.
    requireSetting(/^[{}":,0-9\s]+$/.test(structure));
    return command;
  } catch { throw new SettingsError(400); }
}

const messages = new Map([
  [400,'Invalid settings request'],[401,'Admin authentication required'],[403,'Access denied'],
  [404,'Not found'],[409,'Settings conflict. Reload before editing.'],[413,'Request too large'],
  [415,'JSON required'],[429,'Too many requests'],[503,'Settings unavailable']
]);
export function settingsFailure(status) {
  if (!messages.has(status)) status = 503;
  return { status,body:{ success:false,message:messages.get(status) } };
}

function ensure(ok) { requireSetting(ok,503); }
function validatedValues(values,partial=false) {
  try { return settingsValues(values,partial); }
  catch { throw new SettingsError(503); }
}
function receipt(row,expected) {
  const { revision,changedAt,reason,changes } = row ?? {};
  ensure(Number.isSafeInteger(revision) && revision > 0 && revision <= versionLimit && revision === expected);
  ensure(reasonCodes.includes(reason) && typeof changedAt === 'string' && Number.isFinite(Date.parse(changedAt)) &&
    new Date(changedAt).toISOString() === changedAt);
  return { revision,changedAt,reason,changes:validatedValues(changes,true) };
}

export function changeView(row,command) {
  const result = receipt(row,command.revision+1);
  ensure(result.reason === command.reason && isDeepStrictEqual(result.changes,command.changes));
  return result;
}

export function settingsView(snapshot) {
  const { revision,canManage,history } = snapshot ?? {};
  ensure(Number.isSafeInteger(revision) && revision >= 0 && revision <= versionLimit);
  ensure(typeof canManage === 'boolean' && Array.isArray(history) && history.length === Math.min(revision,10));
  const values = validatedValues(snapshot.values);
  const rows = Array.from(history,(row,index) => receipt(row,revision-index));
  // For each key, its most recent visible change must match the current snapshot.
  const latest = Object.assign({},...(revision <= 10 ? [settingDefaults] : []),
    ...rows.slice().reverse().map(row => row.changes));
  ensure(Object.entries(latest).every(([key,value]) => values[key] === value));
  return { revision,values,canManage,history:rows };
}
