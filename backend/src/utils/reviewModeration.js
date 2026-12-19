export function moderationError(status) {
  const messages = {
    400: 'Invalid review action', 401: 'Session unavailable', 403: 'Moderation permission required',
    404: 'Review unavailable', 409: 'Review changed or action unavailable', 503: 'Review moderation unavailable'
  };
  return Object.assign(new Error(messages[status]), { status });
}

export const reportReasons = Object.freeze(['abuse', 'spam', 'privacy', 'unrelated']);
const decisions = {
  publish: { from: ['pending'], to: 'published', reasons: ['meets_guidelines'] },
  reject: { from: ['pending'], to: 'rejected', reasons: reportReasons },
  remove: { from: ['published', 'reported'], to: 'removed', reasons: reportReasons },
  dismiss: { from: ['reported'], to: 'published', reasons: ['no_violation'] },
  restore: { from: ['removed', 'rejected'], to: 'published', reasons: ['decision_reversed'] },
  report: { from: ['published'], to: 'reported', reasons: reportReasons }
};

export function nextReviewState(state, action, reason) {
  if (typeof action !== 'string' || !Object.hasOwn(decisions, action) ||
      !decisions[action].reasons.includes(reason)) throw moderationError(400);
  const rule = decisions[action];
  if (!rule.from.includes(state)) throw moderationError(409);
  return rule.to;
}

export function parseReviewAction(body, report = false) {
  const keys = report ? ['reason', 'revision'] : ['reason', 'revision', 'action'];
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(body)) ||
      !keys.every(key => Object.hasOwn(body, key)) || Object.keys(body).length !== keys.length ||
      !Number.isSafeInteger(body.revision) || body.revision < 0 || body.revision >= Number.MAX_SAFE_INTEGER) {
    throw moderationError(400);
  }
  const action = report ? 'report' : body.action;
  if ((!report && action === 'report') || typeof action !== 'string' ||
      !Object.hasOwn(decisions, action) || !decisions[action].reasons.includes(body.reason)) throw moderationError(400);
  return { action, reason: body.reason, revision: body.revision };
}

export function summarizeRatings(count, sum) {
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(sum) || count < 0 ||
      sum < count || BigInt(sum) > 5n * BigInt(count)) throw moderationError(409);
  if (!count) return { count: 0, average: null };
  // Round to one decimal place using integer half-up arithmetic.
  const tenth = (20n * BigInt(sum) + BigInt(count)) / (2n * BigInt(count));
  return { count, average: Number(tenth) / 10 };
}
