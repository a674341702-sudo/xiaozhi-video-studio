import assert from 'node:assert/strict';
import { getDecodedAudioMemoryBytes, assertDecodedAudioMemoryBudget, getDecodedAudioMemoryBudget } from '../src/audio-decode-memory.js';

const mib = 1024 * 1024;
assert.equal(getDecodedAudioMemoryBytes({ numberOfChannels: 2, length: 48000 }), 48000 * 2 * 4);
assert.equal(getDecodedAudioMemoryBytes({ numberOfChannels: 1, length: 44100 }), 44100 * 4);
assert.throws(() => getDecodedAudioMemoryBytes(null), /尺寸无效/);
assert.throws(() => getDecodedAudioMemoryBytes({ numberOfChannels: 0, length: 10 }), /尺寸无效/);
assert.throws(() => getDecodedAudioMemoryBytes({ numberOfChannels: 2, length: Number.MAX_SAFE_INTEGER }), /过大/);
assert.equal(assertDecodedAudioMemoryBudget(0, 20, 100), 20);
assert.equal(assertDecodedAudioMemoryBudget(80, 20, 100), 100);
assert.throws(() => assertDecodedAudioMemoryBudget(80, 21, 100), /内存保护上限/);
assert.throws(() => assertDecodedAudioMemoryBudget(-1, 1, 100), /参数无效/);
assert.equal(getDecodedAudioMemoryBudget(1000, 400), 500, 'decoded audio uses no more than half the total budget when room permits');
assert.equal(getDecodedAudioMemoryBudget(1000, 700), 300, 'decoded sources must fit in the budget remaining after the reserved peak');
assert.equal(getDecodedAudioMemoryBudget(1000, 800), 200, 'decoded sources must leave room for WAV handoff copies, not just the OfflineAudioContext output');
assert.throws(() => getDecodedAudioMemoryBudget(1000, 1000), /占满/);
assert.throws(() => getDecodedAudioMemoryBudget(1000, -1), /总内存预算无效/);

import { readFile } from 'node:fs/promises';
const worker = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
assert.match(worker, /getDecodedAudioMemoryBytes\(decoded\)/);
assert.match(worker, /assertDecodedAudioMemoryBudget\(decodedAudioBytes, decodedBytes, maxDecodedAudioBytes\)/);
assert.match(worker, /getDecodedAudioMemoryBudget\(maxFrameBytes, estimatedAudioPeakBytes\)/, 'decoded source budget must reserve mixed output plus WAV handoff peak');

const wavHandoff = worker.match(/if \(hasAudio\) \{([\s\S]*?)\n    \}\n\n    reportFFmpegProgress\(onProgress, 20/);
assert.ok(wavHandoff, 'audio WAV handoff must remain identifiable');
assert.match(wavHandoff[1], /let wavBlob = null;[\s\S]*?let wavData = null;[\s\S]*?try \{/,
  'large WAV representations must be scoped to a cleanup boundary');
assert.match(wavHandoff[1], /finally \{[\s\S]*?wavData = null;[\s\S]*?wavBlob = null;[\s\S]*?audioBuffer = null;/,
  'decoded audio, WAV Blob and WAV bytes must be released on success, failure and cancellation');
assert.ok(
  wavHandoff[1].indexOf('finally {') < wavHandoff[1].length,
  'audio handoff must use a finally cleanup path'
);


const decodeAttempt = worker.match(/const clip = audioClips\[i\];([\s\S]*?)\n  \}\n\n  if \(decodedCount === 0\)/);
assert.ok(decodeAttempt, 'each source audio decode attempt must remain identifiable');
assert.match(decodeAttempt[1], /let arrayBuffer = null;\s*try \{/,
  'source bytes must be declared in the scope shared with their cleanup handler');
assert.match(decodeAttempt[1], /finally \{[\s\S]*?arrayBuffer = null;/,
  'source ArrayBuffer must be released even when decoding or cancellation fails');

console.log('Decoded audio source memory budget tests passed.');
