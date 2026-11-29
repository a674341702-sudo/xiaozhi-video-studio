import assert from 'node:assert/strict';
import { cleanupFailedMediaElement, createMediaElementSafely, addMediaClipSafely } from '../src/media-element-cleanup.js';

const originalRevoke = URL.revokeObjectURL;
const revoked = [];
URL.revokeObjectURL = value => revoked.push(value);
try {
  for (const type of ['video', 'audio', 'image']) {
    const calls = [];
    const element = {
      pause: () => calls.push('pause'),
      removeAttribute: name => calls.push('remove:' + name),
      load: () => calls.push('load')
    };
    cleanupFailedMediaElement(element, 'blob:' + type, type);
    assert.ok(calls.includes('remove:src'));
    assert.ok(calls.includes('load'));
    if (type !== 'image') assert.ok(calls.includes('pause'));
  }
  const pauseFailureCalls = [];
  const brokenPause = {
    pause() { throw new Error('pause failed'); },
    removeAttribute(name) { pauseFailureCalls.push('remove:' + name); },
    load() { pauseFailureCalls.push('load-after-pause-failure'); }
  };
  cleanupFailedMediaElement(brokenPause, 'blob:pause-failure', 'video');
  assert.ok(pauseFailureCalls.includes('remove:src'), 'pause failure must not prevent detaching the source');
  assert.ok(pauseFailureCalls.includes('load-after-pause-failure'), 'pause failure must not prevent resetting the element');

  assert.throws(() => createMediaElementSafely(() => {
    throw new Error('element construction failed');
  }, 'blob:constructor-failure', 'video'), /element construction failed/);
  assert.ok(revoked.includes('blob:constructor-failure'),
    'element constructor failure must revoke the already-created object URL');

  const broken = { removeAttribute() { throw new Error('test'); } };
  cleanupFailedMediaElement(broken, 'blob:broken', 'video');
  assert.deepEqual(revoked, ['blob:video', 'blob:audio', 'blob:image', 'blob:pause-failure', 'blob:constructor-failure', 'blob:broken']);
} finally {
  URL.revokeObjectURL = originalRevoke;

}

URL.revokeObjectURL = value => revoked.push(value);
const failedElementCalls = [];
const failedElement = {
  pause: () => failedElementCalls.push('pause'),
  removeAttribute: name => failedElementCalls.push('remove:' + name),
  load: () => failedElementCalls.push('load')
};
assert.throws(() => addMediaClipSafely({
  addClip() { throw new Error('composition rejected clip'); }
}, { type: 'audio', src: 'blob:rejected', element: failedElement }), /composition rejected clip/);
assert.deepEqual(failedElementCalls, ['pause', 'remove:src', 'load']);
assert.ok(revoked.includes('blob:rejected'), 'failed composition insertion must revoke its temporary object URL');
URL.revokeObjectURL = originalRevoke;

console.log('Failed media import cleanup tests passed.');
