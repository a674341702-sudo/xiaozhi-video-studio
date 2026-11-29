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
assert.deepEqual(revoked, []);

assert.equal(
  applyGeneratedProxy(composition, 'deleted-clip', 'blob:deleted', 'blob:orphan', ),
  false,
  'a proxy for a deleted clip must not be attached'
);
assert.deepEqual(revoked, [], 'the media URL registry, not an individual stale clip callback, owns proxy release');

const replacedClip = { id: 'clip-2', src: 'blob:new-source' };
const replacedComposition = { getClip: id => id === replacedClip.id ? replacedClip : null };
assert.equal(
  applyGeneratedProxy(replacedComposition, 'clip-2', 'blob:old-source', 'blob:stale-proxy', url => revoked.push(url)),
  false,
  'a proxy must not attach when the clip id now points to different source media'
);
assert.deepEqual(revoked, [], 'a stale callback must not revoke a source that another clip may still reference');


const mobileClip = { id: 'clip-mobile', src: 'blob:mobile-source', proxySrc: null, proxyState: 'pending' };
const mobileComposition = { getClip: id => id === mobileClip.id ? mobileClip : null };
assert.equal(
  applyGeneratedProxy(mobileComposition, 'clip-mobile', 'blob:mobile-source', 'blob:mobile-source', url => revoked.push(url)),
  true,
  'a skipped mobile proxy should leave the original media active'
);
assert.equal(mobileClip.proxySrc, null, 'the original URL must not be duplicated as a proxy URL');
assert.equal(mobileClip.proxyState, 'skipped-mobile', 'mobile proxy skipping must not be reported as ready');

console.log('Media proxy lifecycle tests passed.');
