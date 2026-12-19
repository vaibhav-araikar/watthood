import { intakeError, validCaseId } from './disputeIntake.js';

export const outcomes = Object.freeze(['upheld', 'not_upheld', 'inconclusive']);
export const inspectionWindowMs = 15 * 60000;
const fields = { claim: [], assign: ['assigneeId'], investigate: [], resolve: ['outcome', 'finding'] };
const validRevision = value => Number.isSafeInteger(value) && value > 0 && value < Number.MAX_SAFE_INTEGER;
const same = (a, b) => validCaseId(a) && validCaseId(b) && String(a).toLowerCase() === String(b).toLowerCase();
const invalid = () => { throw intakeError(400); };

export function normalizeFinding(value) {
  if (typeof value !== 'string' || value.length > 2000 ||
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uD800-\uDFFF\u202A-\u202E\u2066-\u2069]/u.test(value)) invalid();
  const text = value.replace(/\r\n?/g, '\n').trim().normalize('NFC');
  if (!/[^\p{White_Space}\p{Cf}]/u.test(text) || Array.from(text).length > 1000) invalid();
  return text;
}

export function parseCaseAction(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(body))) invalid();
  const { action, revision, requestId } = body;
  if (typeof action !== 'string' || !Object.hasOwn(fields, action) || !validRevision(revision) ||
      typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId)) invalid();
  const keys = ['action', 'revision', 'requestId', ...fields[action]];
  if (Reflect.ownKeys(body).length !== keys.length || !keys.every(key => Object.hasOwn(body, key))) invalid();
  const command = { action, revision, requestId };
  if (action === 'assign') {
    if (typeof body.assigneeId !== 'string' || !validCaseId(body.assigneeId)) invalid();
    command.assigneeId = body.assigneeId.toLowerCase();
  }
  if (action === 'resolve') {
    if (!outcomes.includes(body.outcome)) invalid();
    command.outcome = body.outcome;
    command.finding = normalizeFinding(body.finding);
  }
  return command;
}

// Commands are parsed before use. Authority comes from locked database records.
export function advanceCase(current, command, actorId, mayAssign = false) {
  if (!validCaseId(actorId)) throw intakeError(401);
  if (!validRevision(command.revision) || command.revision !== current.revision ||
      !['opened', 'assigned', 'investigating'].includes(current.status)) throw intakeError(409);
  const next = { revision: current.revision + 1, status: 'assigned', assigneeId: actorId, outcome: null };
  if (command.action === 'claim') {
    if (current.status !== 'opened') throw intakeError(409);
    return next;
  }
  if (command.action === 'assign') {
    if (!mayAssign) throw intakeError(403);
    if (!validCaseId(command.assigneeId) || same(current.assigneeId, command.assigneeId)) throw intakeError(409);
    return { ...next, assigneeId: command.assigneeId };
  }
  if (!same(current.assigneeId, actorId)) throw intakeError(403);
  if (command.action === 'investigate' && current.status === 'assigned') return { ...next, status: 'investigating' };
  if (command.action === 'resolve' && current.status === 'investigating' && outcomes.includes(command.outcome)) {
    return { ...next, status: 'resolved', outcome: command.outcome };
  }
  throw intakeError(409);
}

export function sameCaseCommand(step, caseId, command) {
  return same(step.caseId, caseId) && step.revision === command.revision + 1 &&
    step.requestId === command.requestId && step.action === command.action &&
    (command.action !== 'assign' || same(step.assigneeId, command.assigneeId)) &&
    (command.action !== 'resolve' || (step.outcome === command.outcome && step.finding === command.finding));
}
export function statusView(id, state) {
  return { id: String(id), status: state.status, revision: state.revision,
    outcome: state.status === 'resolved' ? state.outcome : null };
}
