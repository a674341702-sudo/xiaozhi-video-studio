import assert from 'node:assert/strict';
import { isCurrentProxyGeneration, getOrCreateProxyTask } from '../src/proxy-generation-guard.js';

const cache = new Map();
const firstTask = { state: 'generating', url: null };
cache.set('blob:source', firstTask);
assert.equal(isCurrentProxyGeneration(cache, 'blob:source', firstTask), true);

cache.delete('blob:source');
assert.equal(isCurrentProxyGeneration(cache, 'blob:source', firstTask), false,
  'revoked generation must not restore its stale cache entry');

const secondTask = { state: 'generating', url: null };
cache.set('blob:source', secondTask);
assert.equal(isCurrentProxyGeneration(cache, 'blob:source', firstTask), false,
  'an older FFmpeg task must not overwrite a newer generation');
assert.equal(isCurrentProxyGeneration(cache, 'blob:source', secondTask), true);

let resolveTask;
let calls = 0;
const sharedCache = new Map();
const firstCaller = getOrCreateProxyTask(sharedCache, 'blob:shared', async entry => {
  calls += 1;
  await new Promise(resolve => { resolveTask = resolve; });
  if (sharedCache.get('blob:shared') === entry) {
    sharedCache.set('blob:shared', { state: 'ready', url: 'blob:proxy' });
  }
  return 'blob:proxy';
});
const secondCaller = getOrCreateProxyTask(sharedCache, 'blob:shared', async () => {
  calls += 1;
  return 'blob:wrong-proxy';
});
assert.equal(calls, 0, 'task execution begins after the shared promise is installed');
await Promise.resolve();
assert.equal(calls, 1, 'concurrent callers must not start duplicate FFmpeg work');
assert.equal(sharedCache.get('blob:shared').state, 'generating');
resolveTask();
assert.deepEqual(await Promise.all([firstCaller, secondCaller]), ['blob:proxy', 'blob:proxy']);
assert.equal(calls, 1);

const readyResult = await getOrCreateProxyTask(sharedCache, 'blob:shared', async () => {
  throw new Error('ready cache must not regenerate');
});
assert.equal(readyResult, 'blob:proxy');

console.log('Proxy generation guard and single-flight tests passed.');
