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
assert.equal(getDecodedAudioMemoryBudget(1000, 700), 300, 'decoded sources must fit in the budget remaining after the mixed output reservation');
assert.throws(() => getDecodedAudioMemoryBudget(1000, 1000), /占满/);
assert.throws(() => getDecodedAudioMemoryBudget(1000, -1), /总内存预算无效/);

import { readFile } from 'node:fs/promises';
const worker = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
assert.match(worker, /getDecodedAudioMemoryBytes\(decoded\)/);
assert.match(worker, /assertDecodedAudioMemoryBudget\(decodedAudioBytes, decodedBytes, maxDecodedAudioBytes\)/);
assert.match(worker, /getDecodedAudioMemoryBudget\(maxFrameBytes, estimatedAudioBytes\)/);
console.log('Decoded audio source memory budget tests passed.');
