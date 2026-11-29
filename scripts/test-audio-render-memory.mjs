import assert from 'node:assert/strict';
import { getAudioRenderMemoryEstimate, getAudioExportPeakMemoryEstimate } from '../src/audio-render-memory.js';

const mib = 1024 * 1024;
assert.equal(getAudioRenderMemoryEstimate(1), 48000 * 2 * 4);
assert.equal(getAudioRenderMemoryEstimate(10), 10 * 48000 * 2 * 4);
assert.equal(getAudioExportPeakMemoryEstimate(1), 48000 * 2 * 4 + 3 * (44 + 48000 * 2 * 2));
assert.equal(getAudioExportPeakMemoryEstimate(10, 44100, 1), 10 * 44100 * 4 + 3 * (44 + 10 * 44100 * 2));
assert.equal(getAudioRenderMemoryEstimate(1, 44100, 1), 44100 * 4);
assert.throws(() => getAudioRenderMemoryEstimate(0), /参数无效/);
assert.throws(() => getAudioRenderMemoryEstimate(-1), /参数无效/);
assert.throws(() => getAudioRenderMemoryEstimate(Number.MAX_VALUE), /时长过长/);
assert.throws(() => getAudioExportPeakMemoryEstimate(Number.MAX_VALUE), /时长过长|副本过大/);
assert.ok(getAudioExportPeakMemoryEstimate(30) > getAudioRenderMemoryEstimate(30) * 1.5,
  'peak estimate must include overlapping WAV handoff copies, not only the final WAV');
assert.ok(getAudioRenderMemoryEstimate(30) < 96 * mib, '30-second stereo render should fit the smallest supported device budget');
assert.ok(getAudioRenderMemoryEstimate(300) > 96 * mib, 'five-minute audio should exceed the smallest device audio-buffer budget');
console.log('Offline audio render memory estimate tests passed.');

import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
const preflight = source.indexOf('const estimatedAudioPeakBytes = getAudioExportPeakMemoryEstimate(duration)');
const allocation = source.indexOf('audioBuffer = await renderMixedAudio');
assert.ok(preflight >= 0 && allocation > preflight, 'audio memory must be checked before OfflineAudioContext rendering');
assert.match(source, /assertFrameMemoryBudget\(0, estimatedAudioPeakBytes, maxFrameBytes\)/);
assert.match(source, /getDecodedAudioMemoryBudget\(maxFrameBytes, estimatedAudioBytes\)/,
  'decoded sources should reserve only the render-stage output, not the later WAV handoff copies');
console.log('Offline audio allocation preflight integration tests passed.');
