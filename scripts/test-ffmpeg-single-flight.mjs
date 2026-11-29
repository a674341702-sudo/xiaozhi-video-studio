import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
assert.match(source, /let ffmpegLoadPromise = null;/);
assert.match(source, /if \(ffmpegLoadPromise\) \{/);
assert.match(source, /const instance = await waitForSharedTask\(ffmpegLoadPromise, abortSignal\);/);
assert.match(source, /const pending = loadFFmpegInternal\(onProgress, abortSignal\);/);
assert.match(source, /if \(ffmpegLoadPromise === pending\) ffmpegLoadPromise = null;/);
assert.match(source, /async function loadFFmpegInternal\(onProgress, abortSignal\)/);

assert.match(source, /const pending = loadFFmpegInternal\\(onProgress\\);/,
  'shared initialization must not inherit one caller’s AbortSignal');
assert.match(source, /const instance = await waitForSharedTask\\(ffmpegLoadPromise, abortSignal\\);/,
  'each caller must cancel only its own wait for shared initialization');
assert.match(source, /pending\\.then\\([\\s\\S]*?if \\(ffmpegLoadPromise === pending\\) ffmpegLoadPromise = null;[\\s\\S]*?if \\(ffmpegLoadPromise === pending\\) ffmpegLoadPromise = null;/,
  'the shared initialization slot must clear only after the underlying task settles');
const loader = source.match(/async function loadFFmpegInternal\\(onProgress\\) \\{([\\s\\S]*?)\\n\\}/);
assert.ok(loader, 'shared FFmpeg loader must not accept a caller AbortSignal');
assert.doesNotMatch(loader[1], /abortSignal|terminateOnAbort/,
  'one caller’s cancellation must not terminate the shared initialization worker');

console.log('FFmpeg single-flight initialization tests passed.');
