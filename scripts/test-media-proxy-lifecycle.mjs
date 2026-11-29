import assert from 'node:assert/strict';
import { applyGeneratedProxy } from '../src/media-proxy-lifecycle.js';

const revoked = [];
let changed = 0;
const clip = { id: 'clip-1', src: 'blob:source' };
const composition = { getClip: id => id === clip.id ? clip : null };

assert.equal(
  applyGeneratedProxy(composition, 'clip-1', 'blob:source', 'blob:proxy', url => revoked.push(url), () => changed++),
  true,
  'a proxy should attach while its source clip is still active'
);
assert.equal(clip.proxySrc, 'blob:proxy');
assert.equal(clip.proxyState, 'ready');
assert.equal(changed, 1);
assert.deepEqual(revoked, []);

assert.equal(
  applyGeneratedProxy(composition, 'deleted-clip', 'blob:deleted', 'blob:orphan', url => revoked.push(url)),
  false,
  'a proxy for a deleted clip must not be attached'
);
assert.deepEqual(revoked, ['blob:deleted']);

const replacedClip = { id: 'clip-2', src: 'blob:new-source' };
const replacedComposition = { getClip: id => id === replacedClip.id ? replacedClip : null };
assert.equal(
  applyGeneratedProxy(replacedComposition, 'clip-2', 'blob:old-source', 'blob:stale-proxy', url => revoked.push(url)),
  false,
  'a proxy must not attach when the clip id now points to different source media'
);
assert.deepEqual(revoked, ['blob:deleted', 'blob:old-source']);

console.log('Media proxy lifecycle tests passed.');
