import assert from 'node:assert/strict';
import { assertFrameMemoryBudget } from '../src/export-frame-budget.js';
const mib=1024*1024;
assert.equal(assertFrameMemoryBudget(0,10,100),10);
assert.equal(assertFrameMemoryBudget(90,10,100),100);
// Seed the same budget with audio bytes, then ensure video frames share that cap.
const audioBytes=30;
assert.equal(assertFrameMemoryBudget(audioBytes,40,100),70);
assert.throws(()=>assertFrameMemoryBudget(audioBytes,71,100),/内存保护上限/);
assert.throws(()=>assertFrameMemoryBudget(90,11,100),/内存保护上限/);
assert.throws(()=>assertFrameMemoryBudget(Number.MAX_SAFE_INTEGER,2,Number.MAX_SAFE_INTEGER),/大小无效/);
assert.throws(()=>assertFrameMemoryBudget(-1,1,100),/大小无效/);
assert.throws(()=>assertFrameMemoryBudget(0,0,100),/大小无效/);
assert.throws(()=>assertFrameMemoryBudget(0,mib,0),/大小无效/);
console.log('Export frame memory budget tests passed.');

import { readFile } from 'node:fs/promises';
const workerSource = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
assert.match(workerSource, /assertFrameMemoryBudget\(totalFrameBytes, frameBytes \* 2, maxFrameBytes\)/,
  'frame transfer must reserve the Blob and Uint8Array copies at peak');
assert.match(workerSource, /await ffmpeg\.writeFile\(frameName, frameBuffer\);\s*\/\/ Only the retained FFmpeg filesystem copy remains after the write\.\s*totalFrameBytes = assertFrameMemoryBudget\(totalFrameBytes, frameBytes, maxFrameBytes\)/,
  'after writing, only the retained WASM filesystem copy should remain in the cumulative budget');
console.log('Frame transfer peak-memory integration tests passed.');
