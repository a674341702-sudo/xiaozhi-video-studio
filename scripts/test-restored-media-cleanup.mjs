import assert from 'node:assert/strict';
import { cleanupRestoredMediaElement } from '../src/restored-media-cleanup.js';

for (const kind of ['video', 'audio', 'image']) {
  const calls = [];
  const element = {
    src: 'blob:temporary',
    pause() { calls.push('pause'); },
    removeAttribute(name) { calls.push('remove:' + name); },
    load() { calls.push('load'); }
  };
  assert.equal(cleanupRestoredMediaElement(element), true);
  assert.deepEqual(calls, ['pause', 'remove:src', 'load'], kind + ' should release its media source');
  assert.equal(element.src, 'blob:temporary', 'removeAttribute is the source-detach contract in this mock');
}

assert.equal(cleanupRestoredMediaElement(null), false, 'cleanup should tolerate failure before element construction');

const partiallyBroken = {
  src: 'blob:broken',
  pause() { throw new Error('already stopped'); },
  removeAttribute() { throw new Error('cannot remove attribute'); },
  load() { throw new Error('decoder already gone'); }
};
assert.equal(cleanupRestoredMediaElement(partiallyBroken), true, 'one cleanup failure must not prevent the remaining attempts');

const fallbackElement = { src: 'blob:fallback' };
cleanupRestoredMediaElement(fallbackElement);
assert.equal(fallbackElement.src, '', 'elements without removeAttribute should have src cleared');

console.log('Restored media element cleanup tests passed.');
