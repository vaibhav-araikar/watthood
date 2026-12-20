// These values describe an isolated candidate policy. Existing services never read them.
export const settingDefaults = Object.freeze({
  discoveryRadiusKm:10, discoveryMaxRadiusKm:50, discoveryLimit:20,
  bookingAdvanceDays:7, bookingLeadMinutes:15, bookingMaxMinutes:480
});
export const settingNames = Object.freeze(Object.keys(settingDefaults));
export const reasonCodes = Object.freeze(['operations','safety','correction']);
export const versionLimit = 500;
export const settingsEnabled = (env,name) => env?.NODE_ENV === 'test' &&
  env.PLATFORM_SETTINGS_TEST_ENABLED === 'true' && typeof name === 'string' &&
  /^wh_test_settings_[0-9a-f]{20}$/.test(name);
export class SettingsError extends Error {
  constructor(status) {
    super('Platform settings unavailable');
    this.status = status;
  }
}
export function requireSetting(condition,status=400) {
  if (!condition) throw new SettingsError(status);
}

const ranges = {
  discoveryRadiusKm:[1,50,1], discoveryMaxRadiusKm:[1,50,1], discoveryLimit:[1,50,1],
  bookingAdvanceDays:[1,7,1], bookingLeadMinutes:[15,120,5], bookingMaxMinutes:[30,480,30]
};
function keysOf(value) {
  requireSetting(value && Object.getPrototypeOf(value) === Object.prototype);
  const keys = Reflect.ownKeys(value);
  requireSetting(keys.length && keys.every(key => {
    const field = Object.getOwnPropertyDescriptor(value,key);
    return typeof key === 'string' && field.enumerable && Object.hasOwn(field,'value');
  }));
  return keys;
}
export function settingsValues(input, partial=false) {
  const keys = keysOf(input);
  requireSetting(keys.every(k => settingNames.includes(k)) && (partial || keys.length === settingNames.length));
  const result = {};
  for (const key of settingNames) {
    if (!Object.hasOwn(input,key)) continue;
    const value = input[key];
    const [min,max,step] = ranges[key];
    requireSetting(Number.isSafeInteger(value) && value >= min && value <= max && value % step === 0);
    result[key] = value;
  }
  if ('discoveryRadiusKm' in result && 'discoveryMaxRadiusKm' in result) {
    requireSetting(result.discoveryRadiusKm <= result.discoveryMaxRadiusKm);
  }
  return result;
}
export function parseSettingsChange(input) {
  const keys = keysOf(input);
  requireSetting(keys.length === 4 && keys.every(k => ['revision','requestId','reason','changes'].includes(k)));
  const { revision,requestId,reason,changes } = input;
  requireSetting(Number.isSafeInteger(revision) && revision >= 0 && revision < versionLimit &&
    typeof requestId === 'string' && /^[a-f0-9]{32}$/.test(requestId) && reasonCodes.includes(reason));
  return { revision,requestId,reason,changes:settingsValues(changes,true) };
}
export function changedValues(before,after) {
  return Object.fromEntries(settingNames.filter(k => before[k] !== after[k]).map(k => [k,after[k]]));
}
export function applySettingsChange(current,command) {
  requireSetting(command.revision === current.revision,409);
  const before = settingsValues(current.values);
  const changes = settingsValues(command.changes,true);
  requireSetting(Object.keys(changes).every(k => changes[k] !== before[k]));
  return { revision:current.revision+1,values:settingsValues({ ...before,...changes }) };
}
