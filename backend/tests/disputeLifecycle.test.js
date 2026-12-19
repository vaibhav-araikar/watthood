import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionReviewFixture } from '../scripts/sessionReviewFixture.mjs';
import { advanceCase, normalizeFinding, parseCaseAction, sameCaseCommand, statusView }
  from '../src/utils/disputeLifecycle.js';
import { DisputeStep, DisputeInspection } from '../src/models/disputeLifecycle.model.js';
import { changeTestCase, getTestCaseSummary, getTestCaseStatus, inspectTestCase }
  from '../src/services/disputeLifecycle.service.js';

const { booking, session, host } = sessionReviewFixture();
const caseId = booking._id, actorId = host._id, loginId = session._id, other = host.userId;
const requestId = 'a'.repeat(32);
const claim = { action: 'claim', requestId, revision: 1 };
const assign = { ...claim, action: 'assign', assigneeId: String(other) };
const investigate = { ...claim, action: 'investigate', revision: 2 };
const resolve = { ...claim, action: 'resolve', revision: 3, outcome: 'upheld', finding: 'Checked details' };
const opened = { status: 'opened', revision: 1, assigneeId: null };
const assigned = { status: 'assigned', revision: 2, assigneeId: actorId, outcome: null };
const investigating = { ...assigned, status: 'investigating', revision: 3 };
const resolved = { ...investigating, status: 'resolved', revision: 4, outcome: 'upheld' };
const entry = { caseId, actorId, loginId, ...resolve, ...resolved, previous: 'investigating', inspectionId: other };
const status = code => e => e.status === code;
const invalid = body => assert.throws(() => parseCaseAction(body), status(400));

test('Parse claim, assignment, investigation and resolution commands', () => {
  for (const body of [claim, assign, investigate, resolve]) assert.deepEqual(parseCaseAction(body), body);
});
test('Reject unknown, inherited and malformed actions', () => {
  for (const item of [null, [], {}, Object.create(claim), { ...claim, action: 'constructor' },
    { ...claim, action: 'refund' }, { ...claim, action: ['claim'] }]) invalid(item);
});
test('Reject identity, freeform state and financial overrides', () => {
  for (const field of ['actorId','loginId','assigneeId','status','role','refundPaise','inspectionId','canAssign']) {
    invalid({ ...claim, [field]: 'override' });
  }
});
test('Require safe revision numbers and literal request IDs', () => {
  for (const revision of [0, -1, 1.2, '2', Number.MAX_SAFE_INTEGER]) invalid({ ...claim, revision });
  for (const value of ['', 'A'.repeat(32), 'a'.repeat(31), [requestId], { $ne: null }]) invalid({ ...claim, requestId: value });
});
test('Require explicit valid assignment target', () => {
  for (const assigneeId of [null, other, { $ne: null }, '', [String(other)]]) invalid({ ...assign, assigneeId });
});
test('Normalize private findings and count Unicode code points', () => {
  assert.equal(normalizeFinding(' Cafe\u0301\r\nTest '), 'Café\nTest');
  const text = '🔋'.repeat(1000);
  assert.equal(normalizeFinding(text), text);
  invalid({ ...resolve, finding: text + 'a' });
});
test('Reject unsupported decisions, invisible findings and control characters', () => {
  for (const outcome of ['approved','refund','',null]) invalid({ ...resolve, outcome });
  for (const finding of [' ', '\u200B', 'a\u0000', '\uD800', 'a\u202E', [], null]) invalid({ ...resolve, finding });
});
test('Only an open case can be claimed', () => {
  assert.deepEqual(advanceCase(opened, claim, actorId), assigned);
  assert.throws(() => advanceCase(assigned, { ...claim, revision: 2 }, other), status(409));
});
test('Only authorized dispatchers can assign another investigator', () => {
  assert.throws(() => advanceCase(opened, assign, actorId), status(403));
  assert.equal(advanceCase(opened, assign, actorId, true).assigneeId, String(other));
});
test('Handoff returns an investigation to assigned and requires a different handler', () => {
  assert.deepEqual(advanceCase(investigating, { ...assign, revision: 3 }, actorId, true),
    { ...assigned, revision: 4, assigneeId: String(other) });
  assert.throws(() => advanceCase(assigned, { ...assign, revision: 2, assigneeId: String(actorId) }, other, true), status(409));
});
test('Restrict investigations and decisions to the assignee', () => {
  assert.deepEqual(advanceCase(assigned, investigate, actorId), investigating);
  assert.throws(() => advanceCase(assigned, investigate, other), status(403));
  assert.throws(() => advanceCase(investigating, resolve, other, true), status(403));
});
test('Reject skipped and stale transitions', () => {
  assert.throws(() => advanceCase(assigned, { ...resolve, revision: 2 }, actorId), status(409));
  assert.throws(() => advanceCase(investigating, investigate, actorId), status(409));
});
test('All accepted outcomes close a case without reopening or reassignment', () => {
  for (const outcome of ['upheld','not_upheld','inconclusive']) {
    assert.deepEqual(advanceCase(investigating, { ...resolve, outcome }, actorId), { ...resolved, outcome });
  }
  for (const input of [claim, assign, resolve, investigate]) {
    assert.throws(() => advanceCase(resolved, { ...input, revision: 4 }, actorId, true), status(409));
  }
});
test('Match retries only for the same case, action, revision, request and finding', () => {
  assert.ok(sameCaseCommand(entry, caseId, resolve));
  assert.ok(!sameCaseCommand(entry, other, resolve));
  for (const fields of [{ outcome: 'inconclusive' }, { action: 'claim' }, { revision: 2 },
    { requestId: 'b'.repeat(32) }, { finding: 'Different' }]) {
    assert.ok(!sameCaseCommand(entry, caseId, { ...resolve, ...fields }));
  }
  assert.ok(!sameCaseCommand({ ...assign, caseId, revision: 2 }, caseId, { ...assign, assigneeId: String(actorId) }));
});
test('Only expose case ID, revision, status and final outcome to the reporter', () => {
  assert.deepEqual(statusView(caseId, entry), { id: String(caseId), revision: 4, status: 'resolved', outcome: 'upheld' });
  assert.equal(statusView(caseId, { ...assigned, outcome: 'upheld' }).outcome, null);
});
test('Do not serialize private audit fields', async () => {
  const step = new DisputeStep(entry);
  await step.validate();
  assert.deepEqual(step.toJSON(), {});
  assert.deepEqual(step.toObject(), {});
  assert.equal(DisputeStep.schema.path('finding').options.select, false);
  assert.equal(DisputeStep.schema.path('requestId').options.select, false);
  assert.deepEqual(new DisputeInspection({ actorId, caseId, loginId, revision: 3 }).toJSON(), {});
});
test('Require evidence of inspection and consistent decision transitions', async () => {
  for (const fields of [{ previous: 'assigned' }, { finding: null }, { outcome: null },
    { inspectionId: null }, { assigneeId: other }, { revision: 2 }, { status: 'assigned' }]) {
    await assert.rejects(new DisputeStep({ ...entry, ...fields }).validate(), { name: 'ValidationError' });
  }
});
test('Block query updates and deletes on both audit collections', async () => {
  for (const model of [DisputeStep, DisputeInspection]) {
    await assert.rejects(model.updateOne({}, {}), /append-only/);
    await assert.rejects(model.deleteMany({}), /append-only/);
  }
});
test('All lifecycle operations require the isolated test database', async () => {
  for (const work of [getTestCaseStatus, getTestCaseSummary, inspectTestCase, changeTestCase]) {
    await assert.rejects(work({}, caseId, claim), status(503));
  }
});
