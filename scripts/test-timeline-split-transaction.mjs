import assert from 'node:assert/strict';
import { ContextMenu } from '../src/context-menu.js';

globalThis.document = {
  getElementById() { return null; },
  createElement(type) {
    return {
      tagName: type.toUpperCase(), src: '', preload: '', paused: false,
      pause() { this.paused = true; },
      removeAttribute(name) { if (name === 'src') this.src = ''; },
      load() {}
    };
  }
};
globalThis.Image = class { constructor() { this.src = ''; } };
globalThis.Audio = class { constructor(src) { this.src = src; } };

function makeComposition({ failOnAdd = 0 } = {}) {
  const original = {
    id: 'original', trackId: 'v1', type: 'video', name: '原视频',
    startTime: 0, duration: 10, trimStart: 0, trimEnd: 10,
    src: 'blob:shared', file: null, element: null
  };
  const comp = {
    clips: [original], selectedClipId: original.id, nextId: 0,
    startBatch() { this.batchStarted = true; },
    removeClip(id) {
      const index = this.clips.findIndex(clip => clip.id === id);
      if (index < 0) return false;
      this.clips.splice(index, 1);
      return true;
    },
    addClip(data) {
      this.nextId++;
      if (failOnAdd === this.nextId) throw new Error('simulated split insertion failure');
      const clip = { ...data, id: data.id || `created-${this.nextId}` };
      this.clips.push(clip);
      return clip;
    },
    commitBatch() { this.committed = true; },
    cancelBatch() {
      this.cancelled = true;
      this.clips = [original];
    }
  };
  return { comp, original };
}

const { comp, original } = makeComposition();
const registrations = [];
const menu = Object.create(ContextMenu.prototype);
Object.assign(menu, {
  comp,
  onMediaUrlRegistered(id, url) { registrations.push([id, url]); },
  onCompositionChanged() { this.changed = true; }
});
menu.splitClipAtTime(original, 4);
assert.equal(comp.clips.length, 2);
assert.equal(comp.committed, true);
assert.equal(comp.cancelled, undefined);
assert.equal(registrations.length, 3);
assert.equal(registrations[0][0], comp.clips[0].id);
assert.equal(registrations[1][0], comp.clips[1].id);
assert.deepEqual(registrations.slice(0, 2).map(item => item[1]), ['blob:shared', 'blob:shared']);
assert.deepEqual(registrations[2], ['original', null], 'the replaced clip must relinquish its URL only after both split clips own it');
assert.equal(menu.changed, true);
assert.equal(comp.clips[0].duration + comp.clips[1].duration, 10);
assert.equal(comp.clips[0].trimEnd, comp.clips[1].trimStart);

const failed = makeComposition({ failOnAdd: 2 });
const failedRegistrations = [];
const failedMenu = Object.create(ContextMenu.prototype);
Object.assign(failedMenu, {
  comp: failed.comp,
  onMediaUrlRegistered(id, url) { failedRegistrations.push([id, url]); },
  onCompositionChanged() { assert.fail('failed split must not notify composition changed'); }
});
assert.throws(() => failedMenu.splitClipAtTime(failed.original, 4), /simulated split insertion failure/);
assert.equal(failed.comp.cancelled, true, 'failed split must roll back the composition batch');
assert.deepEqual(failed.comp.clips.map(clip => clip.id), ['original']);
assert.deepEqual(failedRegistrations, [], 'failed split must not mutate URL ownership');
console.log('Timeline split transaction and media URL ownership tests passed.');
