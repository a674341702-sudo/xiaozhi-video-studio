import assert from 'node:assert/strict';
import { ClipboardManager } from '../src/clipboard.js';

globalThis.window = { addEventListener() {} };
globalThis.document = {
  getElementById() { return null; },
  createElement(type) { return { tagName: type.toUpperCase(), src: '', preload: '' }; }
};
globalThis.Image = class { constructor() { this.src = ''; } };
globalThis.Audio = class { constructor(src) { this.src = src; } };

const sourceClip = {
  id: 'source', trackId: 'v1', type: 'video', name: '店铺视频',
  startTime: 0, duration: 3, src: 'blob:source'
};
const registered = [];
let added = false;
const composition = {
  startBatch() { this.started = true; },
  addClip(data) {
    added = true;
    this.addedData = data;
    return { ...data };
  },
  commitBatch() { this.committed = true; }
};
const manager = Object.create(ClipboardManager.prototype);
Object.assign(manager, {
  comp: composition,
  getCurrentTime: () => 5,
  onMediaUrlRegistered(id, url) {
    assert.equal(added, true, 'media URL must be registered only after addClip succeeds');
    registered.push({ id, url });
  },
  onCompositionChanged: null
});
manager.clipboardData = { ...sourceClip };
assert.equal(manager.paste(), true);
assert.equal(composition.started, true);
assert.equal(composition.committed, true);
assert.equal(registered.length, 1);
assert.equal(registered[0].id, composition.addedData.id);
assert.equal(registered[0].url, 'blob:source');
assert.notEqual(registered[0].id, 'source', 'paste must register the newly created clip identity');

let failedRegistrationCount = 0;
let failedBatchCancelled = false;
const failedManager = Object.create(ClipboardManager.prototype);
Object.assign(failedManager, {
  comp: {
    startBatch() {},
    addClip() { throw new Error('simulated insertion failure'); },
    commitBatch() { assert.fail('failed insertion must not commit'); },
    cancelBatch() { failedBatchCancelled = true; }
  },
  getCurrentTime: () => 8,
  onMediaUrlRegistered() { failedRegistrationCount++; },
  onCompositionChanged: null
});
failedManager.clipboardData = { ...sourceClip };
assert.throws(() => failedManager.paste(), /simulated insertion failure/);
assert.equal(failedRegistrationCount, 0, 'failed clip insertion must not leave a phantom URL registry owner');
assert.equal(failedBatchCancelled, true, 'failed paste must close its history batch');

console.log('Clipboard media URL ownership tests passed.');
