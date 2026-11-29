import assert from 'node:assert/strict';
import { createMediaUrlRegistry } from '../src/media-url-registry.js';

const released = [];
const registry = createMediaUrlRegistry(url => released.push(url));

registry.register('clip-a', 'blob:shared');
assert.equal(registry.size, 1);
assert.equal(registry.uniqueUrlCount, 1);

// Split/duplicate clips may share one URL; removing one owner must not revoke it.
registry.register('clip-b', 'blob:shared');
assert.equal(registry.size, 2);
assert.equal(registry.uniqueUrlCount, 1);
registry.register('clip-a', null);
assert.deepEqual(released, [], 'a shared URL must remain alive while another clip owns it');
assert.equal(registry.size, 1);

// Replacing the last owner releases the previous URL exactly once.
registry.register('clip-b', 'blob:replacement');
assert.deepEqual(released, ['blob:shared']);
assert.equal(registry.uniqueUrlCount, 1);

// Re-registering the same URL must not inflate the reference count.
registry.register('clip-b', 'blob:replacement');
registry.register('clip-c', 'blob:replacement');
registry.register('clip-b', null);
assert.deepEqual(released, ['blob:shared'], 'the replacement remains while clip-c references it');

// Replacing an individual clip must not release a URL still used elsewhere.
registry.register('clip-c', 'blob:final');
assert.deepEqual(released, ['blob:shared', 'blob:replacement']);

// releaseAll releases each unique URL once, even if multiple clips share it.
registry.register('clip-d', 'blob:final');
assert.equal(registry.releaseAll(), 1);
assert.deepEqual(released, ['blob:shared', 'blob:replacement', 'blob:final']);
assert.equal(registry.size, 0);
assert.equal(registry.uniqueUrlCount, 0);
assert.equal(registry.releaseAll(), 0);
assert.deepEqual(released, ['blob:shared', 'blob:replacement', 'blob:final']);

console.log('Media URL registry reference-counting tests passed.');
