import assert from 'node:assert/strict';
import { createProjectTabPresence } from '../src/project-tab-presence.js';

let clock = 1000;
const conflicts = [];
const first = createProjectTabPresence({
  tabId: 'tab-a',
  now: () => clock,
  staleAfterMs: 5000,
  onConflict: detail => conflicts.push(detail)
});
const second = createProjectTabPresence({ tabId: 'tab-b', now: () => clock, staleAfterMs: 5000 });
first.setProject('project-1');
second.setProject('project-1');
assert.equal(second.receive(first.message('probe'))?.type, 'heartbeat');
first.receive(second.message('open'));
assert.deepEqual(first.getConflicts(), ['tab-b']);
assert.deepEqual(conflicts, [{ projectId: 'project-1', peerTabId: 'tab-b' }]);
first.receive(second.message('heartbeat'));
assert.equal(conflicts.length, 1, 'same peer should not repeatedly notify');
second.setProject('project-2');
first.receive(second.message('open'));
assert.deepEqual(first.getConflicts(), []);
first.receive({ type: 'close', tabId: 'tab-b' });
assert.deepEqual(first.getConflicts(), []);
second.setProject('project-1');
first.receive(second.message('open'));
assert.equal(conflicts.length, 2, 'returning to a previously shared project should notify again');
clock += 6000;
assert.deepEqual(first.getConflicts(), [], 'stale tabs should expire');
assert.equal(first.receive({ type: 'heartbeat', tabId: 'tab-a', projectId: 'project-1' }), null);
console.log('Project tab presence tests passed.');
