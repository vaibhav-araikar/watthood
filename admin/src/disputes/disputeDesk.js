export const topics = Object.freeze({ meter: 'Meter reading', billing: 'Billing', booking: 'Booking',
  safety: 'Safety', charger_access: 'Charger access', conduct: 'Conduct' });
export const states = Object.freeze({ opened: 'Unassigned', assigned: 'Assigned', investigating: 'In review', resolved: 'Resolved' });
export const decisions = Object.freeze({ upheld: 'Upheld', not_upheld: 'Not upheld', inconclusive: 'Inconclusive' });
export const events = Object.freeze({ opened: 'Case submitted', respond: 'Response submitted', claim: 'Case claimed',
  assign: 'Case assigned', investigate: 'Investigation started', inspect: 'Case inspected', invite: 'Participant invited',
  read: 'Response inspected', resolve: 'Case resolved' });
const agents = ['Investigator', 'Supervisor'];
const valid = ok => { if (!ok) throw new Error('Invalid case data'); };
const id = value => typeof value === 'string' && /^[a-f0-9]{24}$/.test(value);
const positive = v => Number.isSafeInteger(v) && v > 0;
const date = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const known = (obj, key) => typeof key === 'string' && Object.hasOwn(obj, key);
const unique = rows => new Set(rows.map(row => row.id)).size === rows.length;

export function queueView(data) {
  valid(agents.includes(data?.self) && typeof data.canAssign === 'boolean' &&
    Array.isArray(data.targets) && data.targets.length <= 2 && Array.isArray(data.items) && data.items.length <= 50);
  const { self, canAssign } = data;
  valid((!canAssign || self === 'Supervisor') && (canAssign || !data.targets.length));
  const targets = data.targets.map(({ id: key, alias }) => {
    valid(id(key) && agents.includes(alias));
    return { id: key, alias };
  });
  valid(unique(targets) && new Set(targets.map(t => t.alias)).size === targets.length);
  const items = data.items.map(row => {
    const { id: key, category, kind, status, revision, createdAt, owner, outcome } = row;
    valid(id(key) && known(topics, category) && known(states, status) && positive(revision) && date(createdAt));
    valid(kind === (['booking','meter','billing'].includes(category) ? 'dispute' : 'report'));
    valid(status === 'opened' ? owner === null && revision === 1 : agents.includes(owner) && revision >= 2);
    valid(status === 'resolved' ? known(decisions, outcome) : outcome === null);
    valid(Array.isArray(row.history) && row.history.length && row.history[0].action === 'opened');
    const history = row.history.map(({ action, actor, at, revision: n, target }) => {
      valid(known(events, action) && date(at) && positive(n) && n <= revision);
      valid(['opened','respond'].includes(action) ? ['Reporter','Respondent'].includes(actor) : agents.includes(actor));
      valid(action === 'assign' ? agents.includes(target) : target === null);
      return { action, actor, at, revision: n, target };
    });
    return { id: key, category, kind, status, revision, createdAt, owner, outcome, history };
  });
  valid(unique(items));
  return { self, canAssign, targets, items };
}

export function inFilter(row, filter, self) {
  if (filter === 'mine') return row.owner === self && row.status !== 'resolved';
  return filter === 'all' || row.status === filter;
}

export function allowedActions(row, queue) {
  const mine = row.owner === queue.self;
  return {
    claim: row.status === 'opened',
    investigate: mine && row.status === 'assigned',
    inspect: mine && row.status === 'investigating',
    invite: mine && row.status === 'investigating' && row.kind === 'dispute' &&
      !row.history.some(e => e.action === 'invite' && e.revision === row.revision),
    assign: queue.canAssign && row.status !== 'resolved' ? queue.targets.filter(t => t.alias !== row.owner) : []
  };
}

export function parseInspection(row, record, responses) {
  valid(record?.id === row.id && record.revision === row.revision && record.status === 'investigating' &&
    row.status === record.status && record.category === row.category &&
    typeof record.description === 'string' && record.description && record.description.length <= 4000);
  valid(Array.isArray(responses) && responses.length <= 10);
  const entries = responses.map(({ id: key, side, hasImage, createdAt }) => {
    valid(id(key) && ['reporter','respondent'].includes(side) && typeof hasImage === 'boolean' && date(createdAt));
    return { id: key, side, hasImage, createdAt };
  });
  valid(unique(entries));
  return { id: row.id, revision: row.revision, description: record.description, entries };
}

export function responseView(entry, data) {
  valid(data?.id === entry.id && data.side === entry.side && data.hasImage === entry.hasImage &&
    data.createdAt === entry.createdAt && typeof data.text === 'string' && data.text && data.text.length <= 2000);
  let src = null;
  if (entry.hasImage) {
    const b = data.image?.base64;
    valid(data.image?.contentType === 'image/jpeg' && typeof b === 'string' && b.length <= 2796204);
    const raw = atob(b);
    valid(raw.length > 4 && raw.length <= 2097152 && btoa(raw) === b &&
      raw.startsWith('\xff\xd8') && raw.endsWith('\xff\xd9'));
    src = 'data:image/jpeg;base64,' + b;
  } else valid(data.image === null);
  return { id: entry.id, text: data.text, src };
}

export function readyToResolve(row, self, inspection, opened) {
  return row.status === 'investigating' && row.owner === self &&
    inspection?.id === row.id && inspection.revision === row.revision &&
    inspection.entries.length === row.history.filter(e => e.action === 'respond').length &&
    inspection.entries.every(e => opened.includes(e.id));
}

export function decisionInput(outcome, value) {
  valid(known(decisions, outcome) && typeof value === 'string' && value.length <= 2000 &&
    !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uD800-\uDFFF\u202A-\u202E\u2066-\u2069]/u.test(value));
  const finding = value.replace(/\r\n?/g, '\n').trim().normalize('NFC');
  valid(/[^\p{White_Space}\p{Cf}]/u.test(finding) && [...finding].length <= 1000);
  return { outcome, finding };
}

export function deskError(error) {
  switch (error?.status) {
    case 401: case 403: return 'Access unavailable. Check your role or open a fresh preview link.';
    case 409: case 404: return 'The case changed or the inspection expired. Refresh and inspect the case again.';
    case 429: return 'Too many requests. Wait a minute before refreshing.';
    default: return 'Could not confirm the latest status. Refresh before continuing.';
  }
}
