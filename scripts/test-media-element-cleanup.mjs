import assert from 'node:assert/strict';
import { cleanupFailedMediaElement, addMediaClipSafely } from '../src/media-element-cleanup.js';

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
  const broken = { removeAttribute() { throw new Error('test'); } };
  cleanupFailedMediaElement(broken, 'blob:broken', 'video');
  assert.deepEqual(revoked, ['blob:video', 'blob:audio', 'blob:image', 'blob:broken']);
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
