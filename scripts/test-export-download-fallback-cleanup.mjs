import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanupExportDownloadFallback, clearExportDownloadFallbackTimer, resetExportDownloadFallback } from '../src/export-download-fallback.js';

function makeElement({ failHidden = false, failHref = false, failDownload = false, failHandler = false } = {}) {
  const calls = [];
  let hidden = false;
  let onclick = () => {};
  const element = {
    removeAttribute(name) {
      calls.push('remove:' + name);
      if ((name === 'href' && failHref) || (name === 'download' && failDownload)) {
        throw new Error('remove failed');
      }
    },
    get hidden() { return hidden; },
    set hidden(value) {
      calls.push('hidden:' + value);
      if (failHidden) throw new Error('hidden failed');
      hidden = value;
    },
    get onclick() { return onclick; },
    set onclick(value) {
      calls.push('onclick');
      if (failHandler) throw new Error('handler failed');
      onclick = value;
    }
  };
  return { element, calls, get handler() { return onclick; }, get hidden() { return hidden; } };
}

const normal = makeElement();
cleanupExportDownloadFallback(normal.element);
assert.equal(normal.hidden, true);
assert.equal(normal.handler, null);
assert.deepEqual(normal.calls, ['hidden:true', 'remove:href', 'remove:download', 'onclick']);

for (const failure of [
  { failHidden: true },
  { failHref: true },
  { failDownload: true },
  { failHandler: true }
]) {
  const fixture = makeElement(failure);
  const retainedHandler = fixture.handler;
  cleanupExportDownloadFallback(fixture.element);
  assert.ok(fixture.calls.includes('remove:href'));
  assert.ok(fixture.calls.includes('remove:download'));
  assert.ok(fixture.calls.includes('onclick'),
    'all remaining cleanup operations must be attempted after an earlier DOM operation throws');
  if (!failure.failHandler) assert.equal(fixture.handler, null);
  else assert.equal(fixture.handler, retainedHandler);
}

cleanupExportDownloadFallback(null);

const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.match(mainSource, /resetExportDownloadFallback\(/,
  'starting a new export must retire the previous fallback link');
assert.match(mainSource, /scheduleExportDownloadFallbackCleanup\(downloadFallback\)/,
  'both initial and retry fallback links must schedule cleanup');
assert.match(mainSource, /exportDownloadFallbackTimer = null;/,
  'expired timer handles must not remain retained after cleanup');

const timerCalls = [];
assert.equal(clearExportDownloadFallbackTimer(42, timer => timerCalls.push(timer)), null);
assert.deepEqual(timerCalls, [42]);
assert.equal(clearExportDownloadFallbackTimer(null, () => assert.fail('must not clear an absent timer')), null);
assert.equal(clearExportDownloadFallbackTimer(7, () => { throw new Error('timer API failed'); }), null,
  'timer cleanup failure must not escape into export recovery');

const staleFallback = makeElement();
let clearedTimer = null;
assert.equal(resetExportDownloadFallback(staleFallback.element, 99, timer => { clearedTimer = timer; }), null);
assert.equal(clearedTimer, 99);
assert.equal(staleFallback.hidden, true);
assert.equal(staleFallback.handler, null);
assert.deepEqual(staleFallback.calls, ['hidden:true', 'remove:href', 'remove:download', 'onclick']);

console.log('Expired mobile download fallback cleanup tests passed.');
