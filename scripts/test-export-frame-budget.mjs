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
assert.match(workerSource, /await exportFFmpeg\.writeFile\(frameName, frameBuffer\);\s*\/\/ Only the retained FFmpeg filesystem copy remains after the write\.\s*totalFrameBytes = assertFrameMemoryBudget\(totalFrameBytes, frameBytes, maxFrameBytes\)/,
  'after writing, only the retained WASM filesystem copy should remain in the cumulative budget');
console.log('Frame transfer peak-memory integration tests passed.');

import { assertMp4OutputPeakMemoryBudget } from '../src/export-frame-budget.js';
assert.equal(assertMp4OutputPeakMemoryBudget(10,20,100),70,
  'MP4 handoff should account for WASM output, JS readback, and Blob storage');
assert.throws(()=>assertMp4OutputPeakMemoryBudget(10,31,100),/超过手机导出保护上限/);
assert.throws(()=>assertMp4OutputPeakMemoryBudget(-1,1,100),/大小无效/);
assert.throws(()=>assertMp4OutputPeakMemoryBudget(0,0,100),/大小无效/);
assert.throws(()=>assertMp4OutputPeakMemoryBudget(0,Number.MAX_SAFE_INTEGER,100),/大小无效/);
console.log('MP4 output handoff memory tests passed.');

assert.match(workerSource, /assertMp4OutputPeakMemoryBudget\(totalFrameBytes, mp4Data\.byteLength, maxFrameBytes\)/,
  'MP4 readback and Blob creation must share the export peak-memory guard');
console.log('MP4 output handoff integration tests passed.');

assert.match(workerSource, /if \(!hasAudio\) audioBuffer = null;/,
  'unused short audio buffers must be released before video frame rendering');
assert.match(workerSource, /const outputBlob = createMp4Blob\(mp4Data\);\s*\/\/ Blob owns the finished output; drop the JS readback view before cleanup\.\s*mp4Data = null;\s*return \{ blob: outputBlob, ext: 'mp4' \};/,
  'MP4 JS readback bytes must be released after Blob handoff');
console.log('Export handoff reference-release integration tests passed.');
