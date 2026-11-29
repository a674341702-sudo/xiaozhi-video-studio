import assert from 'node:assert/strict';
import { releaseRenderedAudioNodes } from '../src/audio-node-cleanup.js';

function fakeNodes() {
  const events=[];
  const nodes=[{source:{buffer:{decoded:true},stop(){events.push('stop')},disconnect(){events.push('source-disconnect')}},gain:{disconnect(){events.push('gain-disconnect')}}}];
  return {events,nodes};
}
const success=fakeNodes();
const successfulSource=success.nodes[0].source;
releaseRenderedAudioNodes(success.nodes);
assert.deepEqual(success.events,['stop','source-disconnect','gain-disconnect']);
assert.equal(successfulSource.buffer, null, 'decoded PCM must be released after a successful render');
assert.equal(success.nodes.length,0);
const interrupted=fakeNodes();
const interruptedSource=interrupted.nodes[0].source;
releaseRenderedAudioNodes(interrupted.nodes);
assert.deepEqual(interrupted.events,['stop','source-disconnect','gain-disconnect'],'the same cleanup helper is used by renderMixedAudio finally for cancel/error paths');
assert.equal(interruptedSource.buffer, null, 'decoded PCM must also be released after cancellation/error cleanup');
const events=[];
const partial=[{source:{buffer:{decoded:true},stop(){throw new Error('already stopped')},disconnect(){throw new Error('already disconnected')}},gain:{disconnect(){events.push('gain-after-error')}}}];
const partialSource=partial[0].source;
releaseRenderedAudioNodes(partial);
assert.equal(partial.length,0);
assert.ok(events.includes('gain-after-error'));
assert.equal(partialSource.buffer, null, 'one failed cleanup operation must not prevent decoded buffer release');
releaseRenderedAudioNodes(null);
console.log('Offline audio node cleanup tests passed.');
