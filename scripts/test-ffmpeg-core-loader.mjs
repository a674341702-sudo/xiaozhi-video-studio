import assert from 'node:assert/strict';
import { loadFFmpegCoreWithTemporaryWasmUrl } from '../src/ffmpeg-core-loader.js';

const calls = [];
const instance = {
  async load(config) {
    calls.push(['load', config]);
    assert.equal(config.coreURL, '/ffmpeg-core.js');
    assert.equal(config.wasmURL, 'blob:ffmpeg-core');
  },
};
const loaded = await loadFFmpegCoreWithTemporaryWasmUrl({
  instance,
  coreURL: '/ffmpeg-core.js',
  createWasmUrl: async () => 'blob:ffmpeg-core',
  revokeObjectURL: url => calls.push(['revoke', url]),
});
assert.equal(loaded, true);
assert.deepEqual(calls.map(call => call[0]), ['load', 'revoke'],
  'the temporary WASM URL must remain valid until instance.load() settles');
assert.deepEqual(calls[1], ['revoke', 'blob:ffmpeg-core']);

let failureRevoked = false;
await assert.rejects(loadFFmpegCoreWithTemporaryWasmUrl({
  instance: { async load() { throw new Error('worker load failed'); } },
  coreURL: '/ffmpeg-core.js',
  createWasmUrl: async () => 'blob:failed-core',
  revokeObjectURL: url => { failureRevoked = url === 'blob:failed-core'; },
}), /worker load failed/);
assert.equal(failureRevoked, true, 'failed loads must also revoke their temporary WASM URL');

let cleanupErrorPreserved = false;
await assert.rejects(loadFFmpegCoreWithTemporaryWasmUrl({
  instance: { async load() { throw new Error('original load error'); } },
  coreURL: '/ffmpeg-core.js',
  createWasmUrl: async () => 'blob:cleanup-error',
  revokeObjectURL() { throw new Error('cleanup error'); },
}), /original load error/, 'URL cleanup errors must not mask the FFmpeg load failure');

let creationFailedRevokeCount = 0;
await assert.rejects(loadFFmpegCoreWithTemporaryWasmUrl({
  instance,
  coreURL: '/ffmpeg-core.js',
  createWasmUrl: async () => { throw new Error('URL creation failed'); },
  revokeObjectURL() { creationFailedRevokeCount++; },
}), /URL creation failed/);
assert.equal(creationFailedRevokeCount, 0);
console.log('FFmpeg temporary WASM URL lifecycle tests passed.');
