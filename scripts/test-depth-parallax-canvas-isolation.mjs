import assert from 'node:assert/strict';
import { CanvasPreview } from '../src/canvas-preview.js';
import { setDepthParallaxLayers, clearDepthParallaxLayers } from '../src/depth-parallax.js';

function makeContext(canvas) {
  const log = [];
  const stack = [];
  const ctx = {
    canvas,
    log,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    transform: { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 },
    save() {
      stack.push({
        globalAlpha: this.globalAlpha,
        globalCompositeOperation: this.globalCompositeOperation,
        filter: this.filter,
        transform: this.transform
      });
    },
    restore() { Object.assign(this, stack.pop()); },
    getTransform() { return this.transform; },
    setTransform(...args) {
      this.transform = args.length === 1 ? args[0] : { args };
      log.push({ type: 'setTransform', transform: this.transform });
    },
    clearRect(...args) { log.push({ type: 'clearRect', args }); },
    beginPath() {},
    rect() {},
    clip() {},
    translate(x, y) { log.push({ type: 'translate', x, y }); },
    fillRect() {},
    drawImage(element) {
      log.push({
        type: 'drawImage',
        element,
        composite: this.globalCompositeOperation,
        alpha: this.globalAlpha,
        transform: this.transform
      });
    }
  };
  return ctx;
}

const targetCanvas = { width: 320, height: 568 };
const main = makeContext(targetCanvas);
const surface = { width: 320, height: 568 };
const layer = makeContext(surface);
surface.getContext = () => layer;
const photo = { tag: 'original-photo' };
const layers = {
  far: { tag: 'far-layer' },
  middle: { tag: 'middle-layer' },
  near: { tag: 'near-layer' }
};
const clip = {
  id: 'hotel-room',
  type: 'image',
  element: photo,
  startTime: 0,
  duration: 2,
  width: 100,
  height: 100,
  x: 0,
  y: 0,
  fit: 'contain'
};
setDepthParallaxLayers(clip, layers);

const preview = {
  _getDepthLayerSurface: () => surface,
  _drawMediaClip(ctx, element) { ctx.drawImage(element); },
  _drawDepthLayerMedia(ctx, element) { ctx.drawImage(element); }
};
CanvasPreview.prototype._renderImageClip.call(preview, main, clip, 1);

const mainDraws = main.log.filter(item => item.type === 'drawImage');
assert.equal(mainDraws.length, 1, 'main composition should receive one isolated surface');
assert.equal(mainDraws[0].element, surface);
assert.deepEqual(mainDraws[0].transform, { args: [1, 0, 0, 1, 0, 0] });
assert.equal(main.globalAlpha, 1, 'main canvas state must be restored');

const layerDraws = layer.log.filter(item => item.type === 'drawImage');
assert.equal(layerDraws.length, 4, 'isolated surface contains blurred background and three depth layers');
assert.equal(layerDraws[0].element, photo);
assert.equal(layerDraws[0].composite, 'source-over');
assert.deepEqual(layerDraws.slice(1).map(item => item.element), [layers.far, layers.middle, layers.near]);
assert.ok(layerDraws.slice(1).every(item => item.composite === 'lighter'));
assert.equal(layer.globalCompositeOperation, 'source-over');

clearDepthParallaxLayers(clip);
main.log.length = 0;
CanvasPreview.prototype._renderImageClip.call(preview, main, clip, 1);
assert.equal(main.log.filter(item => item.type === 'drawImage').length, 1);
assert.equal(main.log.find(item => item.type === 'drawImage').element, photo);
console.log('Depth parallax canvas isolation tests passed.');
