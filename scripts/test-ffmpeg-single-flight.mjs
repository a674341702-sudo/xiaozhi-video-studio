import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
assert.match(source, /let ffmpegLoadPromise = null;/);
assert.match(source, /if \(!ffmpegLoadPromise\) \{/);
assert.match(source, /const instance = await waitForSharedTask\(ffmpegLoadPromise, abortSignal\);/,
  'each caller must be able to cancel only its own wait');
assert.match(source, /const pending = loadFFmpegInternal\(\);/,
  'shared initialization must not inherit one caller AbortSignal or progress callback');
assert.match(source, /pending\.then\([\s\S]*?if \(ffmpegLoadPromise === pending\) ffmpegLoadPromise = null;[\s\S]*?if \(ffmpegLoadPromise === pending\) ffmpegLoadPromise = null;/,
  'the shared slot must clear only when the underlying initialization settles');

const loader = source.match(/async function loadFFmpegInternal\(\) \{([\s\S]*?)\n\}/);
assert.ok(loader, 'shared FFmpeg loader must not accept a caller AbortSignal');
assert.doesNotMatch(loader[1], /abortSignal|terminateOnAbort/,
  'one caller cancellation must not terminate the shared initialization worker');

console.log('FFmpeg single-flight initialization tests passed.');
