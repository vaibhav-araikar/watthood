// Read only the supplied object so invalid configuration can be tested without a network.
function requireSetting(ok, field) {
  if (!ok) throw new Error('Invalid staging configuration: ' + field);
}

const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const domain = new RegExp('^(?:' + label + '\\.)+[a-z]{2,63}$');
function httpsOrigin(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('https://')) return false;
  try {
    const url = new URL(raw);
    return url.origin === raw && !url.port && url.hostname.length <= 253 &&
      domain.test(url.hostname) && !/\.(?:localhost|local|internal)$/.test(url.hostname);
  } catch { return false; }
}

function validTarget(uri, host, dbName) {
  if (typeof host !== 'string' || !domain.test(host) || host.length > 253 ||
      !host.endsWith('.mongodb.net') || typeof uri !== 'string' || uri.length > 2048) return false;
  // Require one SRV seed. Do not let URI options override TLS or select another database.
  const matched = /^mongodb\+srv:\/\/((?:[A-Za-z0-9._~-]|%[\dA-Fa-f]{2})+):((?:[A-Za-z0-9._~-]|%[\dA-Fa-f]{2})+)@([a-z0-9.-]+)\/([a-z0-9_]*)(?:\?([^#\s]+))?$/.exec(uri);
  if (!matched || matched[3] !== host || (matched[4] && matched[4] !== dbName)) return false;
  try {
    for (const value of matched.slice(1,3)) {
      if (/[\x00-\x1f\x7f]/.test(decodeURIComponent(value))) return false;
    }
  } catch { return false; }
  const seen = new Set();
  for (const option of matched[5]?.split('&') ?? []) {
    if (!/^(?:retryWrites=true|w=majority|appName=[A-Za-z0-9._-]{1,64})$/.test(option)) return false;
    const key = option.split('=')[0];
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

export function startupPolicy(env) {
  if (env.NODE_ENV === 'development' && env.WATTHOOD_ENV === undefined) {
    requireSetting(!env.STAGING_MONGODB_HOST && !/^watthood_staging$/i.test(env.MONGODB_DB_NAME ?? ''),'development target');
    return Object.freeze({mode:'development'});
  }
  requireSetting(env.NODE_ENV === 'production' && env.WATTHOOD_ENV === 'staging','environment');
  requireSetting(typeof env.PORT === 'string' && /^[1-9]\d{0,4}$/.test(env.PORT) && Number(env.PORT) <= 65535,'PORT');
  const dbName = env.MONGODB_DB_NAME;
  requireSetting(dbName === 'watthood_staging','MONGODB_DB_NAME');
  requireSetting(validTarget(env.MONGODB_URI,env.STAGING_MONGODB_HOST,dbName),'MongoDB target');
  const origins = typeof env.CORS_ORIGINS === 'string' ? env.CORS_ORIGINS.split(',') : [];
  requireSetting(origins.length === 2 && origins.every(httpsOrigin) && origins[0] !== origins[1] &&
    origins.includes(env.ADMIN_ORIGIN),'HTTPS origins');
  const secrets = [env.JWT_ACCESS_SECRET,env.OTP_HASH_SECRET];
  requireSetting(secrets.every(value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value) &&
    !/^([a-f0-9]{2})\1{31}$/i.test(value)) && secrets[0].toLowerCase() !== secrets[1].toLowerCase(),'independent secrets');
  for (const [key,value] of Object.entries(env)) {
    if (/_TEST_ENABLED$/i.test(key) || key === 'ADMIN_AUTH_ENABLED') {
      requireSetting(value === 'false','feature switches');
    }
    if (/_DELIVERY_MODE$/i.test(key)) requireSetting(value === 'disabled','delivery modes');
  }
  for (const key of ['WATTHOOD_TEST_MONGO_URI','CHARGING_AUTH_TEST_KEY','ADMIN_TOTP_ENCRYPTION_KEY',
    'OTP_DEV_USER_ID','EMAIL_TEST_TO','RESEND_API_KEY','GMAIL_USER','GMAIL_APP_PASSWORD']) {
    requireSetting(!env[key],'test or delivery credentials');
  }
  return Object.freeze({mode:'staging',port:Number(env.PORT),dbName});
}
