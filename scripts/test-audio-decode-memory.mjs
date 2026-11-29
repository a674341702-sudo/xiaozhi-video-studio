import assert from 'node:assert/strict';
import { decodeAudioData } from '../src/ffmpeg-worker.js';

const input = new ArrayBuffer(32);
let receivedInput = null;
let closeStarted = false;
let closeFinished = false;

class FakeAudioContext {
  async decodeAudioData(buffer) {
    receivedInput = buffer;
    return { duration: 1, sampleRate: 48000 };
  }
  async close() {
    closeStarted = true;
    await Promise.resolve();
    closeFinished = true;
  }
}

const decoded = await decodeAudioData(input, FakeAudioContext);
assert.equal(decoded.duration, 1);
assert.equal(receivedInput, input, 'decode should use the original buffer without a full-size slice copy');
assert.equal(closeStarted, true);
assert.equal(closeFinished, true, 'decoder context cleanup must finish before resolving');

console.log('Audio decode memory tests passed.');

const workerSource = await (await import('node:fs/promises')).readFile(
  new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8'
);
assert.match(workerSource, /const res = await fetch\(clip\.src, \{ signal: abortSignal \}\);[\s\S]*?if \(!res\.ok\)[\s\S]*?res\.arrayBuffer\(\)/,
  'remote audio sources must reject HTTP errors before attempting to decode the response body');

import { readFileAsArrayBuffer } from '../src/ffmpeg-worker.js';

const originalFileReader = globalThis.FileReader;
let removedAbortListener = false;
class ThrowingFileReader {
  readAsArrayBuffer() { throw new Error('synchronous reader failure'); }
}
globalThis.FileReader = ThrowingFileReader;
const controller = new AbortController();
const originalRemove = controller.signal.removeEventListener.bind(controller.signal);
controller.signal.removeEventListener = (type, listener) => {
  if (type === 'abort') removedAbortListener = true;
  return originalRemove(type, listener);
};
await assert.rejects(readFileAsArrayBuffer({}, controller.signal), /synchronous reader failure/);
assert.equal(removedAbortListener, true,
  'a synchronous FileReader failure must remove the abort listener');
globalThis.FileReader = originalFileReader;
console.log('Synchronous FileReader cleanup test passed.');
