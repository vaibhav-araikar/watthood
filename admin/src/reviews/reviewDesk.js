export const issues = ['privacy', 'spam', 'abuse', 'unrelated'];
export const reasons = {
  privacy: 'Privacy concern', spam: 'Spam', abuse: 'Abusive content', unrelated: 'Unrelated content',
  meets_guidelines: 'Meets guidelines', no_violation: 'No violation', decision_reversed: 'Decision reversed'
};
export const states = {
  published: 'Published', reported: 'Reported', rejected: 'Rejected', removed: 'Removed', pending: 'Pending'
};
export const directions = { driver_to_host: 'Driver → Host', host_to_driver: 'Host → Driver' };
export const actions = {
  publish: { label: 'Publish', reasons: ['meets_guidelines'], to: 'published' },
  reject: { label: 'Reject', reasons: issues, to: 'rejected' },
  dismiss: { label: 'Dismiss report', reasons: ['no_violation'], to: 'published' },
  remove: { label: 'Remove', reasons: issues, to: 'removed' },
  restore: { label: 'Restore', reasons: ['decision_reversed'], to: 'published' }
};
export const choices = {
  pending: ['publish', 'reject'], reported: ['dismiss', 'remove'], published: ['remove'],
  removed: ['restore'], rejected: ['restore']
};
const priority = ['reported', 'pending', 'published', 'removed', 'rejected'];
const required = condition => { if (!condition) throw new Error('Invalid moderation response'); };
function date(value) {
  required(typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value);
  return value;
}
function allowed(map, value) {
  return typeof value === 'string' && Object.hasOwn(map, value);
}
export function parseQueue(response) {
  required(Array.isArray(response?.items) && response.items.length <= 50);
  const ids = new Set();
  return response.items.map(row => {
    const { id, direction, rating, createdAt, revision, state } = row;
    required(typeof id === 'string' && /^[a-f0-9]{24}$/.test(id) && !ids.has(id));
    ids.add(id);
    required(allowed(directions, direction) && allowed(states, state));
    required(Number.isInteger(rating) && rating >= 1 && rating <= 5);
    required(Number.isSafeInteger(revision) && revision >= 0 && revision < Number.MAX_SAFE_INTEGER);
    required(Array.isArray(row.history) && row.history.length === Math.min(revision, 10));
    const history = row.history.map((entry, i) => {
      const { action, state: next, reason, createdAt: time } = entry;
      const previous = row.history[i + 1]?.state ?? (entry.revision === 1 ? 'pending' : null);
      required(entry.revision === revision - i);
      if (action === 'report') {
        required(issues.includes(reason) && next === 'reported' && (previous === 'published' || previous === null));
      } else {
        required(allowed(actions, action) && actions[action].to === next && actions[action].reasons.includes(reason));
        if (previous !== null) required(choices[previous]?.includes(action));
      }
      return { action, state: next, reason, revision: entry.revision, createdAt: date(time) };
    });
    required(state === (history[0]?.state ?? 'pending'));
    return { id, direction, rating, state, revision, createdAt: date(createdAt), history };
  }).sort((a, b) => priority.indexOf(a.state) - priority.indexOf(b.state) || a.createdAt.localeCompare(b.createdAt));
}

export function readComment(data, row) {
  required(['id', 'direction', 'state', 'rating', 'revision'].every(k => data?.[k] === row[k]));
  required(data.reportReason === (row.state === 'reported' ? row.history[0].reason : null));
  required(typeof data.comment === 'string' && Array.from(data.comment).length <= 500);
  return data.comment;
}

export function decision(row, action, reason) {
  required(allowed(choices, row.state) && choices[row.state].includes(action) && actions[action].reasons.includes(reason));
  required(Number.isSafeInteger(row.revision) && row.revision >= 0 && row.revision < Number.MAX_SAFE_INTEGER);
  return { action, reason, revision: row.revision };
}
export function checkReceipt(data, row, action) {
  required(choices[row.state].includes(action) && data?.id === row.id &&
    data.revision === row.revision + 1 && data.state === actions[action].to);
  return states[data.state];
}
export function filterRows(rows, group, direction = 'all') {
  return rows.filter(row => (direction === 'all' || direction === row.direction) &&
    (group === 'all' || group === row.state || (group === 'hidden' && ['rejected', 'removed'].includes(row.state))));
}
export function safeError(error) {
  switch (error?.status) {
    case 401: return 'Session unavailable. Open a fresh preview link.';
    case 403: return 'Moderation access denied.';
    case 404: case 409: return 'Review changed or inspection expired. Refresh the queue and inspect again.';
    case 429: return 'Too many requests. Wait a minute before refreshing.';
    default: return 'Unable to confirm the result. Refresh the queue before trying again.';
  }
}
