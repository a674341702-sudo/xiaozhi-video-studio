import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { invalidateFFmpegInstance } from '../src/ffmpeg-instance-recovery.js';

let current = { id: 'broken', terminateCount: 0, terminate() { this.terminateCount++; } };
let resetCount = 0;
assert.equal(invalidateFFmpegInstance(current, () => current?.id === 'broken', () => {
  current = null;
  resetCount++;
}), true);
assert.equal(resetCount, 1);
assert.equal(current, null);

const replacement = { id: 'replacement', terminateCount: 0, terminate() { this.terminateCount++; } };
current = replacement;
const stale = { id: 'stale', terminateCount: 0, terminate() { this.terminateCount++; } };
assert.equal(invalidateFFmpegInstance(stale, () => current === stale, () => {
  current = null;
  resetCount++;
}), false, 'a stale failed worker must not clear its replacement');
assert.equal(current, replacement);
assert.equal(stale.terminateCount, 1);

const throwing = { terminate() { throw new Error('already terminated'); } };
assert.equal(invalidateFFmpegInstance(throwing, () => current === replacement, () => {
  current = null;
  resetCount++;
}), true, 'state reset must proceed even when worker termination throws');
assert.equal(current, null);
assert.equal(invalidateFFmpegInstance(null, () => true, () => {}), false);

const worker = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
assert.match(worker, /catch \(error\) \{[\s\S]*?invalidateFFmpegInstance\(encoder, \(\) => ffmpeg === encoder/);
assert.equal((worker.match(/invalidateFFmpegInstance\(encoder, \(\) => ffmpeg === encoder/g) || []).length, 3,
  'exec failure, output read failure, and cancellation must all retire only their own worker');
assert.match(worker, /catch \(err\) \{[\s\S]*?try \{ instance\.terminate\(\); \} catch \(_\) \{\} \n    if \(ffmpeg === instance\)/,
  'a stale initialization worker must be terminated without clearing its replacement');
assert.match(worker, /const terminateEncoder = \(\) => \{[\s\S]*?invalidateFFmpegInstance\(encoder, \(\) => ffmpeg === encoder/,
  'cancellation must use the same identity-guarded worker retirement path');
console.log('FFmpeg instance recovery tests passed.');
