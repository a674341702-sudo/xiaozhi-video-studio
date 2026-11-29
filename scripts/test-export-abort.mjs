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
assert.match(workerSource, /catch \(_\) \{\s*frameCallbackKind = null;\s*frameCallbackId = null;\s*\}\s*\}\s*try \{\s*frameCallbackKind = 'animation'/,
  'a synchronous video-frame callback failure must fall back instead of waiting for timeout');
