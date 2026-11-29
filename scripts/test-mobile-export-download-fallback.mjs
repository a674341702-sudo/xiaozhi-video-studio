import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const worker = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
const downloader = await readFile(new URL('../src/download-blob.js', import.meta.url), 'utf8');
const fallbackCleanup = await readFile(new URL('../src/export-download-fallback.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');

assert.match(html, /id="export-download-fallback"[^>]*hidden/);
assert.match(main, /const downloadUrl = downloadBlob\(blob, filename\)/);
assert.match(main, /downloadFallback\.href = downloadUrl/);
assert.match(main, /downloadFallback\.download = filename/);
assert.match(main, /downloadFallback\.hidden = false/);
assert.match(main, /5 \* 60 \* 1000/);
assert.match(worker, /export \{ downloadBlob \} from '\.\/download-blob\.js'/);
assert.match(downloader, /return url;/);
assert.match(downloader, /5 \* 60 \* 1000/);
assert.match(css, /\.export-download-fallback\s*\{/);
assert.match(css, /env\(safe-area-inset-bottom\)/);
console.log('Mobile export download fallback tests passed.');

assert.match(main, /function scheduleExportDownloadFallbackCleanup\(element\)/,
  'initial and retry fallback expiry must share the resilient cleanup helper');
assert.match(main, /exportDownloadFallbackTimer = null;[\\s\\S]*?cleanupExportDownloadFallback\(element\)/,
  'expiry callback must clear its retained timer handle before releasing the fallback');
assert.ok(fallbackCleanup.includes("try { element.onclick = null; } catch (_) {}"),
  'the Blob-holding click closure must be released even if another DOM cleanup operation fails');


assert.match(main, /let exportDownloadFallbackTimer = null/);
assert.match(main, /downloadFallback\.onclick = event =>/);
assert.match(main, /event\.preventDefault\(\)/);
assert.match(main, /const retryUrl = downloadBlob\(blob, filename\)/);
assert.match(main, /clearExportDownloadFallbackTimer\(exportDownloadFallbackTimer\)/);
assert.match(main, /resetExportDownloadFallback\(/);
