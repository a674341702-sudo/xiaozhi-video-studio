import assert from 'node:assert/strict';
import { runAbortableVideoSeekBatch } from '../src/video-seek-batch.js';

let siblingAborted = false;
const primaryError = new Error('first video seek failed');
await assert.rejects(
  runAbortableVideoSeekBatch([
    async () => { throw primaryError; },
    signal => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => {
        siblingAborted = true;
        reject(new DOMException('Aborted', 'AbortError'));
      }, { once: true });
    }),
  ]),
  error => error === primaryError,
);
assert.equal(siblingAborted, true, 'a failed seek must cancel sibling seeks immediately');

const parent = new AbortController();
parent.abort();
await assert.rejects(
  runAbortableVideoSeekBatch([async () => assert.fail('aborted batch must not start tasks')], parent.signal),
  error => error?.name === 'AbortError',
);

let parentListenerRemoved = false;
const fakeParent = {
  aborted: false,
  addEventListener(type, callback) { this.callback = callback; },
  removeEventListener(type, callback) { parentListenerRemoved = callback === this.callback; },
};
await runAbortableVideoSeekBatch([async signal => {
  assert.equal(signal.aborted, false);
}], fakeParent);
assert.equal(parentListenerRemoved, true, 'batch must detach its parent abort listener');

console.log('Abortable concurrent video seek batch tests passed.');
