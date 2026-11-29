import assert from 'node:assert/strict';
import { waitForMediaReady } from '../src/wait-for-media-ready.js';

class FakeMediaElement {
  listeners = new Map();
  addEventListener(name, callback) {
    const list = this.listeners.get(name) || [];
    list.push(callback);
    this.listeners.set(name, list);
  }
  removeEventListener(name, callback) {
    this.listeners.set(name, (this.listeners.get(name) || []).filter(item => item !== callback));
  }
  dispatch(name) {
    for (const callback of [...(this.listeners.get(name) || [])]) callback();
  }
  listenerCount() {
    return [...this.listeners.values()].reduce((sum, list) => sum + list.length, 0);
  }
}

const cancelledElement = new FakeMediaElement();
let cancelled = false;
const cancelledWait = waitForMediaReady(cancelledElement, () => false, 'loadeddata', 5000, () => cancelled);
setTimeout(() => { cancelled = true; }, 10);
assert.equal(await cancelledWait, false, 'cancelled imports should stop waiting before timeout');
assert.equal(cancelledElement.listenerCount(), 0, 'cancellation must detach media listeners');

const readyElement = new FakeMediaElement();
const readyWait = waitForMediaReady(readyElement, () => false, 'loadeddata', 5000);
readyElement.dispatch('loadeddata');
assert.equal(await readyWait, true, 'loaded media event should resolve readiness');
assert.equal(readyElement.listenerCount(), 0, 'successful readiness must detach listeners');

const alreadyCancelled = await waitForMediaReady(new FakeMediaElement(), () => false, 'loadeddata', 5000, () => true);
assert.equal(alreadyCancelled, false, 'already cancelled imports should not register listeners');

console.log('Cancellable media readiness tests passed.');
