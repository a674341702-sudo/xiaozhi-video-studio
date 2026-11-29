import assert from 'node:assert/strict';
import { Composition } from '../src/composition.js';
import { ContextMenu } from '../src/context-menu.js';
import { ClipboardManager } from '../src/clipboard.js';
import { createMediaUrlRegistry } from '../src/media-url-registry.js';

const released = [];
const registry = createMediaUrlRegistry(url => released.push(url));
const mediaElements = [];
globalThis.document = {
  getElementById() { return null; },
  createElement(type) {
    const element = {
      tagName: type.toUpperCase(), src: '', preload: '', playsInline: false, muted: false,
      paused: false, pause() { this.paused = true; },
      removeAttribute(name) { if (name === 'src') this.src = ''; },
      load() {}
    };
    mediaElements.push(element);
    return element;
  }
};
globalThis.Image = class {
  constructor() { this.src = ''; this.tagName = 'IMG'; mediaElements.push(this); }
};
globalThis.Audio = class {
  constructor(src) { this.src = src; this.tagName = 'AUDIO'; mediaElements.push(this); }
};
globalThis.window = { addEventListener() {} };

const comp = new Composition(720, 1280);
const source = comp.addClip({
  id: 'source-clip', trackId: 'v1', type: 'video', name: '原视频',
  startTime: 0, duration: 10, trimStart: 0, trimEnd: 10,
  src: 'blob:workflow-shared', file: new Blob(['video'], { type: 'video/mp4' }),
  element: document.createElement('video')
});
registry.register(source.id, source.src);

const contextMenu = Object.create(ContextMenu.prototype);
Object.assign(contextMenu, {
  comp,
  onMediaUrlRegistered: (id, url) => registry.register(id, url),
  onCompositionChanged() {}
});
contextMenu.splitClipAtTime(source, 4);
assert.equal(comp.clips.length, 2);
const splitIds = comp.clips.map(clip => clip.id);
assert.equal(registry.size, 2);
assert.deepEqual(released, [], 'split must not revoke the URL still used by replacement clips');

assert.equal(comp.undo(), true, 'undo split should restore the original clip');
assert.deepEqual(comp.clips.map(clip => clip.id), ['source-clip']);
assert.equal(comp.getClip('source-clip').src, 'blob:workflow-shared');
assert.equal(comp.redo(), true, 'redo split should restore both split clips');
assert.deepEqual(comp.clips.map(clip => clip.id), splitIds);
assert.equal(comp.clips.reduce((sum, clip) => sum + clip.duration, 0), 10);
assert.deepEqual(released, [], 'undo/redo must not revoke URLs retained by history snapshots');

const clipboard = Object.create(ClipboardManager.prototype);
Object.assign(clipboard, {
  comp,
  getCurrentTime: () => 12,
  onCompositionChanged() {},
  onMediaUrlRegistered: (id, url) => registry.register(id, url),
  clipboardData: null,
  _recreateElement: ClipboardManager.prototype._recreateElement
});
comp.selectedClipId = splitIds[1];
assert.equal(clipboard.copy(), true);
assert.equal(clipboard.paste(), true);
assert.equal(comp.clips.length, 3);
const pasted = comp.getSelectedClip();
assert.ok(pasted);
assert.equal(pasted.src, 'blob:workflow-shared');
assert.equal(registry.size, 3);

assert.equal(comp.removeClip(pasted.id), true);
assert.equal(comp.undo(), true, 'undo delete should restore pasted clip');
assert.ok(comp.getClip(pasted.id));
assert.equal(comp.getClip(pasted.id).src, 'blob:workflow-shared');
assert.equal(comp.redo(), true, 'redo delete should remove pasted clip again');
assert.equal(comp.getClip(pasted.id), null);
assert.deepEqual(released, [], 'deletion remains undoable and must retain its media URL');

assert.equal(comp.undo(), true, 'restore pasted clip for subsequent copy/delete sequence');
assert.ok(comp.getClip(pasted.id));
assert.equal(comp.removeClip(splitIds[0]), true);
assert.equal(comp.undo(), true, 'undo deleting one split segment should restore its identity');
assert.ok(comp.getClip(splitIds[0]));
assert.equal(comp.getClip(splitIds[0]).src, 'blob:workflow-shared');
assert.deepEqual(released, [], 'shared URL must survive all interleaved history operations');

registry.releaseAll();
assert.deepEqual(released, ['blob:workflow-shared'], 'project teardown should revoke the shared URL exactly once');
assert.equal(registry.size, 0);
console.log('Real Composition split/copy/paste/delete/undo/redo media ownership integration test passed.');
