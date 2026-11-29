import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/canvas-preview.js', import.meta.url), 'utf8');
assert.match(source, /if \(!this\.isPlaying\)\s*\{/,
  'preview renderer must not seek on every animation frame during playback');
assert.match(source, /video\.addEventListener\('seeked', repaintWhenFrameReady\)/,
  'paused scrubbing must repaint after asynchronous media seek');
assert.match(source, /if \(Math\.abs\(video\.currentTime - clipOffset\) > 0\.04\) return;/,
  'preview must not draw a stale frame while seek is pending');
assert.match(source, /typeof video\.readyState === 'number' && video\.readyState < 2/,
  'preview must wait until a decoded frame is available');
assert.match(source, /video\.addEventListener\('loadeddata', repaintWhenFrameReady\)/,
  'preview must repaint when media data becomes available without a seek event');
assert.match(source, /video\.addEventListener\('canplay', repaintWhenFrameReady\)/,
  'preview must repaint when the browser can provide a frame after loading');
const worker = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
const seek = worker.match(/function seekVideoToOffset\(video, offset, abortSignal\) \{([\s\S]*?)\n\}\n\n\/\*\*/);
assert.ok(seek, 'export video seek helper must remain identifiable');
assert.match(seek[1], /videoFrameFallbackTimer = setTimeout\(\(\) => \{/ ,
  'a bounded timer must guard against a stalled requestVideoFrameCallback');
assert.match(seek[1], /videoFrameFallbackTimer = setTimeout\([\s\S]*?scheduleNextPaint\(/,
  'embedded browsers with a stalled requestVideoFrameCallback must use the shared next-paint fallback');
assert.match(seek[1], /\}, 250\);/,
  'the video-frame fallback must happen after the intended short delay');
assert.match(seek[1], /clearTimeout\(videoFrameFallbackTimer\)/,
  'the fallback timer must be released when seek completes or is cancelled');
assert.match(seek[1], /cancelVideoFrameCallback\?\.\(frameCallbackId\)/,
  'the stalled video-frame callback must be cancelled before scheduling its fallback');
assert.match(seek[1], /const scheduleNextPaint = callback =>/,
  'video seek completion must use a shared paint scheduler');
assert.match(seek[1], /typeof requestAnimationFrame === 'function'/,
  'video seek must detect WebViews without requestAnimationFrame');
assert.match(seek[1], /kind: 'timeout', id: setTimeout\(callback, 16\)/,
  'older WebViews must fall back to a short timer when animation frames are unavailable');
assert.match(seek[1], /frameCallbackKind === 'timeout'[\s\S]*?clearTimeout\(frameCallbackId\)/,
  'timer-based paint fallback must be cancellable during seek cleanup');

console.log('Preview video seek and stale-frame regression tests passed.');
