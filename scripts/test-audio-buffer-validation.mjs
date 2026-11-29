import assert from 'node:assert/strict';
import { inspectAudioBufferSignal } from '../src/audio-buffer-validation.js';

function buffer(channels) {
  return {
    numberOfChannels: channels.length,
    length: channels[0]?.length || 0,
    getChannelData(index) { return Float32Array.from(channels[index]); }
  };
}

const valid = inspectAudioBufferSignal(buffer([[0.1, -0.1, 0.2], [0.1, -0.1, 0.2]]));
assert.ok(valid.peak > 0.19 && valid.peak < 0.21);
assert.ok(valid.rms > 0.1);
assert.equal(valid.clippedSamples, false);
assert.throws(() => inspectAudioBufferSignal(buffer([[0, 0, 0]])), /接近静音/);
assert.throws(() => inspectAudioBufferSignal(buffer([[0, Number.NaN, 0.2]])), /无效音频采样/);
assert.throws(() => inspectAudioBufferSignal({ numberOfChannels: 3, length: 1, getChannelData: () => new Float32Array(1) }), /格式无效/);

console.log('Rendered audio signal validation tests passed.');
