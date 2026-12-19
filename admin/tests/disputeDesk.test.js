import test from 'node:test';
import assert from 'node:assert/strict';
import { queueView, inFilter, allowedActions, parseInspection, responseView,
  readyToResolve, decisionInput, deskError } from '../src/disputes/disputeDesk.js';

const id = 'a'.repeat(24), at = '2026-12-20T00:00:00.000Z';
const event = { action: 'opened', actor: 'Reporter', at, revision: 1, target: null };
const start = { id, category: 'meter', kind: 'dispute', status: 'opened', owner: null,
  revision: 1, outcome: null, createdAt: at, history: [event] };
const self = 'Investigator';
const queue = { self, canAssign: false, targets: [], items: [start] };
const supervisor = { self: 'Supervisor', canAssign: true, targets: [{ id: 'c'.repeat(24), alias: self }], items: [start] };
const row = { ...start, status: 'investigating', owner: self, revision: 3,
  history: [event, { ...event, action: 'respond' }] };
const response = { id: 'b'.repeat(24), createdAt: at, side: 'reporter', hasImage: true };
const inspection = { id, revision: 3, description: 'Meter problem', entries: [response] };
const text = { ...response, text: 'Sample', hasImage: false, image: null };

test('Queue excludes raw evidence, identities, findings and login data', () => {
  const data = { ...queue, token: 'secret', items: [{ ...start, description: 'private', response: 'private',
    reporterId: 'private', history: [{ ...event, loginId: id, finding: 'private' }] }] };
  assert.deepEqual(queueView(data), queue);
});
test('Reject unrecognized desks, privilege mismatches and assignment target leaks', () => {
  for (const change of [{ self: 'driver' }, { canAssign: true }, { targets: supervisor.targets }]) {
    assert.throws(() => queueView({ ...queue, ...change }));
  }
  assert.deepEqual(queueView(supervisor), supervisor);
});
test('Reject duplicate or oversized queues and bad references', () => {
  for (const items of [[start,start], Array(51).fill(start), [{ ...start, id: '../' }]]) {
    assert.throws(() => queueView({ ...queue, items }));
  }
});
test('Reject invalid topics, states, times and outcomes', () => {
  for (const change of [{ category: 'constructor' }, { kind: 'report' }, { owner: self }, { status: 'deleted' },
    { createdAt: 'soon' }, { outcome: 'upheld' }, { revision: 0 }]) {
    assert.throws(() => queueView({ ...queue, items: [{ ...start, ...change }] }));
  }
});
test('Audit requires opening event, known action, role and valid revision', () => {
  for (const history of [[], [{ ...event, actor: 'Anonymous' }], [event, { ...event, revision: 9 }],
    [event, { ...event, action: '__proto__' }], [event, { ...event, action: 'assign', actor: self }]]) {
    assert.throws(() => queueView({ ...queue, items: [{ ...start, history }] }));
  }
});
test('My active cases excludes other desks and completed investigations', () => {
  assert.ok(inFilter(row, 'mine', self));
  assert.ok(!inFilter(row, 'mine', 'Supervisor'));
  assert.ok(!inFilter({ ...row, status: 'resolved' }, 'mine', self));
  assert.ok(inFilter(start, 'opened', self));
});
test('Only unassigned cases can be claimed', () => {
  assert.ok(allowedActions(start, queue).claim);
  assert.ok(!allowedActions(row, queue).claim);
});
test('Only the assignee can investigate or inspect', () => {
  assert.ok(allowedActions({ ...row, status: 'assigned' }, queue).investigate);
  assert.ok(allowedActions(row, queue).inspect);
  assert.ok(!allowedActions(row, supervisor).inspect);
});
test('Assignment excludes current owner and closed cases', () => {
  assert.deepEqual(allowedActions(start, supervisor).assign, supervisor.targets);
  assert.deepEqual(allowedActions(row, supervisor).assign, []);
  assert.deepEqual(allowedActions({ ...row, owner: 'Supervisor', status: 'resolved' }, supervisor).assign, []);
});
test('Invitations exclude reports and cannot repeat at one revision', () => {
  assert.ok(allowedActions(row, queue).invite);
  assert.ok(!allowedActions({ ...row, kind: 'report' }, queue).invite);
  const invite = { ...event, action: 'invite', revision: 3 };
  assert.ok(!allowedActions({ ...row, history: [event, invite] }, queue).invite);
  assert.ok(allowedActions({ ...row, history: [event, { ...invite, revision: 2 }] }, queue).invite);
});
test('Inspection is case and revision bound', () => {
  const data = { ...row, description: inspection.description };
  assert.deepEqual(parseInspection(row, data, [response]), inspection);
  assert.throws(() => parseInspection(row, { ...data, revision: 4 }, []));
  assert.throws(() => parseInspection(row, { ...data, id: response.id }, []));
  assert.throws(() => parseInspection(row, data, [response,response]));
});
test('Reject images with incorrect type and response mismatches', () => {
  const data = { ...response, text: 'Read this', image: { contentType: 'image/jpeg', base64: '/9gAAf/Z' } };
  assert.equal(responseView(response, data).src, 'data:image/jpeg;base64,/9gAAf/Z');
  assert.throws(() => responseView(response, { ...data, image: { ...data.image, contentType: 'image/svg+xml' } }));
  assert.throws(() => responseView(response, { ...data, image: { ...data.image, base64: 'AAAAAAAA' } }));
  assert.throws(() => responseView(response, { ...data, id }));
});
test('Text-only evidence cannot smuggle an image', () => {
  assert.deepEqual(responseView(text, text), { id: text.id, text: text.text, src: null });
  assert.throws(() => responseView(text, { ...text, image: {} }));
});
test('Every response needs inspection before resolution', () => {
  assert.ok(!readyToResolve(row, self, inspection, []));
  assert.ok(readyToResolve(row, self, inspection, [response.id]));
  assert.ok(!readyToResolve(row, self, { ...inspection, revision: 2 }, [response.id]));
  assert.ok(!readyToResolve(row, 'Supervisor', inspection, [response.id]));
});
test('Late response disables resolution even before the list is reloaded', () => {
  assert.ok(!readyToResolve({ ...row, history: [...row.history, { action: 'respond' }] }, self, inspection, [response.id]));
});
test('Validate private findings and allowed decisions', () => {
  assert.deepEqual(decisionInput('upheld', ' sample '), { outcome: 'upheld', finding: 'sample' });
  for (const value of ['', '  ', '\u200b', 'x\u202e', 'a'.repeat(1001)]) {
    assert.throws(() => decisionInput('inconclusive', value));
  }
  assert.throws(() => decisionInput('refund', 'test'));
});
test('Desk errors never echo server data', () => {
  for (const status of [400,401,403,404,409,429,500]) assert.doesNotMatch(deskError({ status, message: 'SECRET' }), /SECRET/);
});
