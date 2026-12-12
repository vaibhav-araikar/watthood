// Accept only explicit review actions and bounded, printable documentation.
export const reviewActions = ['approve', 'reject', 'return_to_draft', 'suspend', 'reopen'];
export const verificationMethods = ['site_inspection', 'independent_survey'];
export const reviewChecks = ['location', 'equipment', 'metering', 'electricalSafety', 'propertyAuthorization', 'safeAccess'];
export const validReviewId = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value,key));
const validText = (value,min,max) => typeof value === 'string' && value.trim().length >= min && value.trim().length <= max && !/[\u0000-\u001f\u007f-\u009f]/.test(value);
export function parseReviewRevision(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value ? date : null;
}
export function parseChargerReview(id, body) {
  if (!validReviewId(id) || !body || !reviewActions.includes(body.action)) return null;
  const approval = body.action === 'approve';
  if (!exactKeys(body, approval ? ['action','reason','expectedUpdatedAt','verification'] : ['action','reason','expectedUpdatedAt'])) return null;
  const expectedUpdatedAt = parseReviewRevision(body.expectedUpdatedAt);
  if (!expectedUpdatedAt || !validText(body.reason,10,300)) return null;
  const result = {id, action:body.action, reason:body.reason.trim(), expectedUpdatedAt};
  if (approval) {
    const v = body.verification;
    if (!exactKeys(v,['method','reference','checks']) || !verificationMethods.includes(v.method) || !validText(v.reference,10,300) || !exactKeys(v.checks,reviewChecks) || !reviewChecks.every(key=>v.checks[key]===true)) return null;
    result.verification={method:v.method,reference:v.reference.trim(),checks:{...v.checks}};
  }
  return result;
}
export function nextReviewStatus(status, availability, action) {
  if (action === 'suspend') return status === 'approved' && ['offline','available','maintenance'].includes(availability) ? 'suspended' : null;
  if (availability !== 'offline') return null;
  if (status === 'suspended' && action === 'reopen') return 'draft';
  if (status === 'pending_review' && action === 'approve') return 'approved';
  if (status === 'pending_review' && action === 'reject') return 'rejected';
  if (status === 'rejected' && action === 'return_to_draft') return 'draft';
  return null;
}
