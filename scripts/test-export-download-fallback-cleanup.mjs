import assert from 'node:assert/strict';
import { cleanupExportDownloadFallback } from '../src/export-download-fallback.js';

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
console.log('Expired mobile download fallback cleanup tests passed.');
