import assert from 'node:assert/strict';
import { applyGeneratedProxy } from '../src/media-proxy-lifecycle.js';

let changed = 0;
const clip = { id: 'clip-1', src: 'blob:source' };
const composition = { getClip: id => id === clip.id ? clip : null };

assert.equal(
  applyGeneratedProxy(composition, 'clip-1', 'blob:source', 'blob:proxy', () => changed++),
  true,
  'a proxy should attach while its source clip is still active'
);
assert.equal(clip.proxySrc, 'blob:proxy');
assert.equal(clip.proxyState, 'ready');
assert.equal(changed, 1);

assert.equal(
  applyGeneratedProxy(composition, 'deleted-clip', 'blob:deleted', 'blob:orphan'),
  false,
  'a proxy for a deleted clip must not be attached'
);

const replacedClip = { id: 'clip-2', src: 'blob:new-source' };
const replacedComposition = { getClip: id => id === replacedClip.id ? replacedClip : null };
assert.equal(
  applyGeneratedProxy(replacedComposition, 'clip-2', 'blob:old-source', 'blob:stale-proxy'),
  false,
  'a proxy must not attach when the clip id now points to different source media'
);

const failedClip = { id: 'clip-failed', src: 'blob:failed-source', proxySrc: null, proxyState: 'pending' };
const failedComposition = { getClip: id => id === failedClip.id ? failedClip : null };
assert.equal(
  applyGeneratedProxy(failedComposition, 'clip-failed', 'blob:failed-source', 'blob:failed-source', undefined, 'failed'),
  true,
  'a desktop proxy failure should leave the original media active'
);
assert.equal(failedClip.proxySrc, null);
assert.equal(failedClip.proxyState, 'failed', 'desktop proxy failure must not be mislabeled as a mobile skip');

const mobileClip = { id: 'clip-mobile', src: 'blob:mobile-source', proxySrc: null, proxyState: 'pending' };
const mobileComposition = { getClip: id => id === mobileClip.id ? mobileClip : null };
assert.equal(
  applyGeneratedProxy(mobileComposition, 'clip-mobile', 'blob:mobile-source', 'blob:mobile-source', undefined, 'skipped-mobile'),
  true,
  'a skipped mobile proxy should leave the original media active'
);
assert.equal(mobileClip.proxySrc, null, 'the original URL must not be duplicated as a proxy URL');
assert.equal(mobileClip.proxyState, 'skipped-mobile', 'mobile proxy skipping must not be reported as ready');

console.log('Media proxy lifecycle tests passed.');
