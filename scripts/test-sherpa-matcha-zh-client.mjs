import assert from 'node:assert/strict';
import { createSherpaMatchaZhClient } from '../src/tts/sherpa-matcha-zh-client.js';

class FakeWorker {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.listeners = new Map();
    this.messages = [];
    this.terminated = false;
    FakeWorker.instances.push(this);
  }
  addEventListener(type, callback) {
    const list = this.listeners.get(type) || [];
    list.push(callback);
    this.listeners.set(type, list);
  }
  removeEventListener(type, callback) {
    this.listeners.set(type, (this.listeners.get(type) || []).filter(item => item !== callback));
  }
  emit(type, data) {
    for (const callback of this.listeners.get(type) || []) callback({ data });
  }
  postMessage(message) { this.messages.push(message); }
  terminate() { this.terminated = true; }
}

const workerUrl = new URL('https://example.test/tts/sherpa-onnx-tts.worker.js');
const client = createSherpaMatchaZhClient({
  workerUrl,
  WorkerClass: FakeWorker,
  readyTimeoutMs: 1000,
  generationTimeoutMs: 1000,
  now: () => 1234,
});
const worker = FakeWorker.instances.at(-1);
assert.equal(worker.url, workerUrl);
worker.emit('message', { type: 'sherpa-onnx-tts-progress', status: 'loading model' });
worker.emit('message', { type: 'sherpa-onnx-tts-ready', modelType: 2, numSpeakers: 1, lang: 'zh' });
assert.equal((await client.ready).modelType, 2);

const generation = client.generate('  欢迎来到小智视频。  ');
// generate() waits for the already-resolved ready promise before posting.
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(worker.messages.at(-1), {
  type: 'generate',
  text: '欢迎来到小智视频。',
  sid: 0,
  speed: 1,
});
worker.emit('message', {
  type: 'sherpa-onnx-tts-result',
  samples: new Float32Array([-0.5, 0, 0.5]),
  sampleRate: 22050,
});
const file = await generation;
assert.equal(file.name, 'xiaozhi-ai-voice-1234.wav');
assert.equal(file.type, 'audio/wav');
assert.equal(file.size, 50);
const bytes = new Uint8Array(await file.arrayBuffer());
assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'RIFF');
assert.equal(new DataView(bytes.buffer).getUint32(24, true), 22050);

await assert.rejects(client.generate(''), /narration text/);
await assert.rejects(client.generate('测试', { speed: 0 }), /Speech speed/);
client.dispose();
assert.equal(worker.terminated, true);
await assert.rejects(client.generate('再次生成'), /closed/);

const wrongModel = createSherpaMatchaZhClient({
  workerUrl,
  WorkerClass: FakeWorker,
  readyTimeoutMs: 1000,
});
const wrongWorker = FakeWorker.instances.at(-1);
wrongWorker.emit('message', { type: 'sherpa-onnx-tts-ready', modelType: 0 });
await assert.rejects(wrongModel.ready, /modelType=2/);
assert.equal(wrongWorker.terminated, true);

const workerError = createSherpaMatchaZhClient({
  workerUrl,
  WorkerClass: FakeWorker,
  readyTimeoutMs: 1000,
});
const failedWorker = FakeWorker.instances.at(-1);
failedWorker.emit('message', { type: 'error', message: 'model load failed' });
await assert.rejects(workerError.ready, /model load failed/);
assert.equal(failedWorker.terminated, true);

console.log('Sherpa Matcha Chinese worker client tests passed.');
