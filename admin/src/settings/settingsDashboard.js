export const path = '/api/v1/admin/platform-settings';
export const reasons = Object.freeze({ operations:'Operations', safety:'Safety', correction:'Correction' });
export const fields = [
  ['discoveryRadiusKm','Default radius','km',1,50,1,10],
  ['discoveryMaxRadiusKm','Maximum radius','km',1,50,1,50],
  ['discoveryLimit','Result limit','chargers',1,50,1,20],
  ['bookingAdvanceDays','Booking horizon','days',1,7,1,7],
  ['bookingLeadMinutes','Minimum notice','min',15,120,5,15],
  ['bookingMaxMinutes','Maximum duration','min',30,480,30,480]
].map(([key,label,unit,min,max,step,initial]) => Object.freeze({ key,label,unit,min,max,step,initial }));
const names = fields.map(f => f.key);
const defaults = Object.fromEntries(fields.map(f => [f.key,f.initial]));
export const validKey = key => typeof key === 'string' && /^[0-9a-f]{64}$/.test(key);
export const mayEdit = state => state?.canManage === true && state.revision < 500;
function check(condition) {
  if (!condition) throw new Error('Invalid settings data');
}
function exact(obj,keys,partial=false) {
  check(obj && Object.getPrototypeOf(obj) === Object.prototype);
  const found = Reflect.ownKeys(obj);
  check(found.length > 0 && (partial || found.length === keys.length) &&
    found.every(k => keys.includes(k) && Object.hasOwn(Object.getOwnPropertyDescriptor(obj,k),'value')));
}
const validNumber = (v,f) => Number.isSafeInteger(v) && v >= f.min && v <= f.max && v % f.step === 0;
function numbers(input,partial=false) {
  exact(input,names,partial);
  const result = {};
  for (const f of fields) if (Object.hasOwn(input,f.key)) {
    check(validNumber(input[f.key],f));
    result[f.key] = input[f.key];
  }
  check(!(result.discoveryRadiusKm > result.discoveryMaxRadiusKm));
  return result;
}
function unwrap(response) {
  exact(response,['success','data']);
  check(response.success === true);
  return response.data;
}
function row(data,expected) {
  exact(data,['revision','reason','changedAt','changes']);
  const { revision,reason,changedAt,changes } = data;
  check(Number.isInteger(revision) && revision === expected && revision > 0 && revision <= 500);
  check(typeof reason === 'string' && Object.hasOwn(reasons,reason));
  check(typeof changedAt === 'string' && Number.isFinite(Date.parse(changedAt)) &&
    new Date(changedAt).toISOString() === changedAt);
  return { revision,reason,changedAt,changes:numbers(changes,true) };
}
export function snapshot(response) {
  const data = unwrap(response);
  exact(data,['revision','values','canManage','history']);
  const { revision,canManage,history } = data;
  check(Number.isInteger(revision) && revision >= 0 && revision <= 500 && typeof canManage === 'boolean');
  check(Array.isArray(history) && history.length === Math.min(revision,10));
  const values = numbers(data.values);
  const rows = Array.from(history,(item,i) => row(item,revision-i));
  const known = revision <= 10 ? { ...defaults } : {};
  for (const item of rows.slice().reverse()) {
    for (const [key,value] of Object.entries(item.changes)) check(known[key] !== value);
    Object.assign(known,item.changes);
    numbers(known,true);
  }
  check(Object.keys(known).every(k => known[k] === values[k]));
  return { revision,values,canManage,history:rows };
}
export function receipt(response,sent) {
  const saved = row(unwrap(response),sent.revision+1);
  check(saved.reason === sent.reason);
  exact(saved.changes,Object.keys(sent.changes));
  check(Object.keys(sent.changes).every(k => sent.changes[k] === saved.changes[k]));
  return saved;
}
export const formValues = values => Object.fromEntries(names.map(k => [k,String(values[k])]));
export function inspectDraft(values,draft) {
  exact(draft,names);
  const errors = {}, changes = {};
  for (const f of fields) {
    const raw = draft[f.key];
    if (typeof raw !== 'string' || !/^[1-9][0-9]{0,2}$/.test(raw) || !validNumber(Number(raw),f)) {
      errors[f.key] = 'Enter '+f.min+'–'+f.max+(f.step > 1 ? ' in steps of '+f.step : ' as a whole number')+'.';
    } else if (Number(raw) !== values[f.key]) changes[f.key] = Number(raw);
  }
  if (!errors.discoveryRadiusKm && !errors.discoveryMaxRadiusKm &&
      Number(draft.discoveryRadiusKm) > Number(draft.discoveryMaxRadiusKm)) {
    errors.discoveryRadiusKm = 'Use a radius within the maximum.';
  }
  return { errors,changes,dirty:names.some(k => draft[k] !== String(values[k])) };
}
export function prepare(state,draft,reason,requestId=crypto.randomUUID().replaceAll('-','')) {
  check(mayEdit(state) && Number.isInteger(state.revision) && state.revision >= 0);
  check(typeof reason === 'string' && Object.hasOwn(reasons,reason));
  check(typeof requestId === 'string' && /^[0-9a-f]{32}$/.test(requestId));
  const { changes,errors } = inspectDraft(numbers(state.values),draft);
  check(!Object.keys(errors).length && Object.keys(changes).length);
  return Object.freeze({ revision:state.revision,reason,requestId,changes:Object.freeze(changes) });
}
// Keep only the proposed keys. All other fields must follow the newer snapshot.
export function reapply(latest,sent) {
  check(mayEdit(latest) && latest.revision > sent.revision);
  return formValues({ ...latest.values,...numbers(sent.changes,true) });
}
export function safeMessage(status) {
  if (status === 429) return 'Too many requests. Wait a minute before retrying.';
  if (status === 400) return 'Check your entries and review the changes again.';
  if (status === 409) return 'A newer revision is available. Compare your changes before saving.';
  return 'The preview could not confirm the result. Check your connection and try again.';
}
export async function exchange(key,signal,sent) {
  check(validKey(key));
  const headers = { Authorization:'Bearer '+key,'X-WattHood-Settings':'1' };
  if (sent) headers['Content-Type'] = 'application/json';
  const response = await fetch(path,{
    headers,signal,method:sent ? 'PATCH' : 'GET',body:sent ? JSON.stringify(sent) : undefined,
    cache:'no-store',credentials:'omit',redirect:'error',mode:'same-origin',referrerPolicy:'no-referrer'
  });
  if (response.status !== 200) throw Object.assign(new Error('Settings unavailable'),{ status:response.status });
  check(/^application\/json\b/i.test(response.headers.get('content-type') ?? ''));
  const body = await response.json();
  return sent ? receipt(body,sent) : snapshot(body);
}
