import assert from 'node:assert/strict';
import { Composition } from '../src/composition.js';
import { createMediaUrlRegistry } from '../src/media-url-registry.js';

const released = [];
const registry = createMediaUrlRegistry(url => released.push(url));
const composition = new Composition(720, 1280);
composition.onMediaUrlOwnershipChanged = references => registry.sync(references);

const element = {
  src: 'blob:history-prune',
  pause() {},
  removeAttribute(name) { if (name === 'src') this.src = ''; },
  load() {}
};
composition.addClip({
  id: 'prunable-image',
  trackId: 'img1',
  type: 'image',
  name: '可撤销图片',
  startTime: 0,
  duration: 3,
  src: 'blob:history-prune',
  element
});
assert.deepEqual(released, [], 'active clip and history snapshots must retain the URL');
assert.equal(registry.uniqueUrlCount, 1);

assert.equal(composition.removeClip('prunable-image'), true);
assert.deepEqual(released, [], 'deleting a clip must retain its URL while undo can restore it');
assert.equal(registry.uniqueUrlCount, 1);

// Advance beyond the 100-entry history limit. The add/delete snapshots that
// were the final owners of this URL must eventually be evicted and release it.
for (let index = 0; index < 100; index++) {
  composition.setDimensions(720 + index + 1, 1280);
}
assert.equal(composition.history.stack.length, 100, 'history must remain bounded');
assert.deepEqual(released, ['blob:history-prune'],
  'URL should be revoked after every snapshot capable of restoring the clip is pruned');
assert.equal(registry.size, 0);
assert.equal(registry.uniqueUrlCount, 0);

// A shared URL must remain alive while any active clip still owns it, even
// when the other clip and its history entries are pruned.
const sharedReleased = [];
const sharedRegistry = createMediaUrlRegistry(url => sharedReleased.push(url));
const sharedComposition = new Composition(720, 1280);
sharedComposition.onMediaUrlOwnershipChanged = references => sharedRegistry.sync(references);
for (const id of ['shared-a', 'shared-b']) {
  sharedComposition.addClip({
    id, trackId: 'img1', type: 'image', name: id,
    startTime: 0, duration: 2, src: 'blob:shared-retained',
    element: { src: 'blob:shared-retained' }
  });
}
sharedComposition.removeClip('shared-a');
for (let index = 0; index < 100; index++) {
  sharedComposition.setDimensions(800 + index + 1, 1280);
}
assert.deepEqual(sharedReleased, [],
  'pruning one clip history must not revoke a URL still owned by another active clip');
assert.equal(sharedRegistry.uniqueUrlCount, 1);

console.log('History media URL ownership and pruning tests passed.');
