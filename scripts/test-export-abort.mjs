import assert from 'node:assert/strict';
import { rethrowExportAbort } from '../src/ffmpeg-worker.js';

const abort = new Error('user cancelled');
abort.name = 'AbortError';
assert.throws(() => rethrowExportAbort(abort), error => error === abort && error.name === 'AbortError');
assert.doesNotThrow(() => rethrowExportAbort(new Error('decode failed')));
assert.doesNotThrow(() => rethrowExportAbort(null));
console.log('Export cancellation propagation tests passed.');

const workerSource = await (await import('node:fs/promises')).readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
assert.match(workerSource, /abortSignal\.addEventListener\('abort', terminateEncoder, \{ once: true \}\);[\s\S]*?mp4Data = await encoder\.readFile\('export\.mp4'\);[\s\S]*?checkAborted\(\);/);
console.log('MP4 readback cancellation guard tests passed.');

assert.match(workerSource, /cancelVideoFrameCallback\(frameCallbackId\)/,
  'cancelling a seek after seeked must cancel its pending decoded-frame callback');
assert.match(workerSource, /cancelAnimationFrame\(frameCallbackId\)/,
  'cancelling a seek fallback must cancel its pending animation-frame callback');

assert.match(workerSource, /Some embedded\/mobile browsers expose the API but fail to schedule it/,
  'video-frame callback failures must use the animation-frame fallback on embedded browsers');
assert.match(workerSource, /catch \(_\) \{\s*frameCallbackKind = null;\s*frameCallbackId = null;\s*\}\s*\}\s*try \{\s*const fallback = scheduleNextPaint\(/,
  'a synchronous video-frame callback failure must use the shared paint fallback instead of waiting for timeout');

assert.match(workerSource, /video\.addEventListener\('loadeddata', onDataReady\)/,
  'an already-positioned video must finish waiting when its first decoded frame becomes available');
assert.match(workerSource, /video\.addEventListener\('canplay', onDataReady\)/,
  'canplay must also release a same-timestamp seek wait');
assert.match(workerSource, /if \(!\(Math\.abs\(video\.currentTime - safeOffset\) <= 0\.01 && video\.readyState < 2\)\) \{\s*video\.currentTime = safeOffset;/,
  'do not assign the same timestamp when waiting for the initial decoded frame');

assert.match(workerSource, /const onSeeked = \(\) => \{\s*\/\/ loadeddata and canplay may both fire[\s\S]*?if \(handled \|\| frameCallbackId !== null\) return;/,
  'multiple readiness events must not schedule duplicate frame callbacks for one seek');

const initializationBlock = workerSource.match(/async function loadFFmpegInternal\(\) \{([\s\S]*?)\n\}/);
assert.ok(initializationBlock, 'shared FFmpeg initialization must be identifiable');
assert.doesNotMatch(initializationBlock[1], /abortSignal|terminateOnAbort/,
  'shared initialization must not be owned by an individual export cancellation signal');
assert.match(initializationBlock[1], /try \{[\s\S]*?instance\.on\('log'/,
  'FFmpeg log listener registration must be protected by initialization cleanup');
assert.match(initializationBlock[1], /catch \(err\) \{[\s\S]*?instance\.terminate\(\)/,
  'failed shared initialization must terminate its partial FFmpeg instance');
assert.match(workerSource, /function reportFFmpegProgress\(onProgress, \.\.\.args\)[\s\S]*?try \{\s*onProgress\(\.\.\.args\);\s*\} catch \(error\)/,
  'a faulty UI progress callback must not invalidate a healthy FFmpeg instance');
const callbackCalls = [...workerSource.matchAll(/onProgress\s*\(/g)];
assert.equal(callbackCalls.length, 1,
  'all progress notifications must pass through the guarded callback wrapper');
assert.match(workerSource, /try \{\s*await cleanupFiles\(inputFiles, exportFFmpeg\);\s*\} finally \{[\s\S]*?offscreenCanvas\.width = 0[\s\S]*?offscreenCanvas\.height = 0/,
  'offscreen canvas backing stores must be released even if FFmpeg file cleanup fails');
assert.match(workerSource, /reportFFmpegProgress\(onProgress, 100\)/,
  'shared and newly loaded FFmpeg instances must use guarded progress reporting');
assert.doesNotMatch(initializationBlock[1], /onProgress|reportFFmpegProgress/,
  'shared initialization must not retain an individual caller progress callback');
assert.match(workerSource, /reportFFmpegProgress\(onProgress, 0\);[\s\S]*?const pending = loadFFmpegInternal\(\);/,
  'each caller receives its own guarded loading progress notification');
assert.match(workerSource, /reportFFmpegProgress\(onProgress, 100\)/,
  'successful FFmpeg loading must use guarded completion progress reporting');
console.log('Shared FFmpeg initialization cleanup and callback guards tests passed.');
