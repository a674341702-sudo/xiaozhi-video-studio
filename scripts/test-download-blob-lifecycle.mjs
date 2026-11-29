import assert from 'node:assert/strict';
import { downloadBlob } from '../src/download-blob.js';

const timers = [];
const created = [];
const revoked = [];
const clicks = [];
const removed = [];
const urlApi = {
  createObjectURL(blob) {
    const url = `blob:download-${created.length + 1}`;
    created.push({ blob, url });
    return url;
  },
  revokeObjectURL(url) { revoked.push(url); }
};
function makeDocument({ clickError = null, appendError = null, createError = null } = {}) {
  return {
    body: {
      appendChild(anchor) {
        if (appendError) throw appendError;
        anchor.appended = true;
      }
    },
    createElement(tag) {
      assert.equal(tag, 'a');
      if (createError) throw createError;
      return {
        style: {},
        click() {
          clicks.push(this.href);
          if (clickError) throw clickError;
        },
        remove() { removed.push(this.href); }
      };
    }
  };
}
const schedule = (callback, delay) => timers.push({ callback, delay });
const blob = new Blob(['mp4 bytes'], { type: 'video/mp4' });
const firstUrl = downloadBlob(blob, 'merchant.mp4', {
  urlApi, documentRef: makeDocument(), setTimeoutFn: schedule
});
assert.equal(firstUrl, 'blob:download-1');
assert.deepEqual(clicks, [firstUrl], 'download helper must initiate an anchor click');
assert.deepEqual(removed, [firstUrl], 'temporary anchor should be detached after click');
assert.equal(timers[0].delay, 5 * 60 * 1000, 'mobile download URL should remain alive for five minutes');
assert.deepEqual(revoked, [], 'URL must not be revoked before the handoff window expires');
timers[0].callback();
assert.deepEqual(revoked, [firstUrl], 'URL should be revoked after its retention window');

const clickFailure = new Error('synthetic click failure');
assert.throws(() => downloadBlob(blob, 'failed.mp4', {
  urlApi, documentRef: makeDocument({ clickError: clickFailure }), setTimeoutFn: schedule
}), /synthetic click failure/);
assert.deepEqual(revoked, [firstUrl, 'blob:download-2'], 'failed click must immediately revoke its URL');
assert.deepEqual(removed, [firstUrl, 'blob:download-2'], 'failed click must still detach its temporary anchor');

const appendFailure = new Error('synthetic append failure');
assert.throws(() => downloadBlob(blob, 'append-failed.mp4', {
  urlApi, documentRef: makeDocument({ appendError: appendFailure }), setTimeoutFn: schedule
}), /synthetic append failure/);
assert.deepEqual(revoked, [firstUrl, 'blob:download-2', 'blob:download-3'], 'append failure must not leak the created URL');

const createFailure = new Error('synthetic createElement failure');
assert.throws(() => downloadBlob(blob, 'create-failed.mp4', {
  urlApi, documentRef: makeDocument({ createError: createFailure }), setTimeoutFn: schedule
}), /synthetic createElement failure/);
assert.deepEqual(revoked, [
  firstUrl, 'blob:download-2', 'blob:download-3', 'blob:download-4'
], 'createElement failure must immediately revoke the already-created URL');

const timerFailure = new Error('synthetic timer failure');
assert.throws(() => downloadBlob(blob, 'timer-failed.mp4', {
  urlApi, documentRef: makeDocument(), setTimeoutFn: () => { throw timerFailure; }
}), /synthetic timer failure/);
assert.deepEqual(revoked, [
  firstUrl, 'blob:download-2', 'blob:download-3', 'blob:download-4', 'blob:download-5'
], 'failure to schedule URL expiry must not leak the URL');
assert.deepEqual(removed.slice(-1), ['blob:download-5'],
  'the temporary anchor should still be detached when expiry scheduling fails');

console.log('Blob download initiation, mobile URL retention and failure cleanup tests passed.');
