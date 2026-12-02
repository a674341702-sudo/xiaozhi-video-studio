import assert from 'node:assert/strict';
import { getDepthLayerBands, getDepthParallaxOffsets } from '../src/depth-parallax.js';

const bands = getDepthLayerBands([0, 1, 2, 3, 4, 5, 6, 7, 8]);
assert.equal(bands.valid, true);
assert.equal(bands.count, 9);
assert.ok(bands.farMax < bands.nearMin);
assert.equal(bands.nearIsHigh, true);

const reversed = getDepthLayerBands([0, 1, 2, 3, 4, 5, 6, 7, 8], { nearIsHigh: false });
assert.equal(reversed.valid, true);
assert.ok(reversed.farMax > reversed.nearMin);

assert.equal(getDepthLayerBands([1, 1, 1]).valid, false);
assert.equal(getDepthLayerBands([1, Number.NaN]).valid, false);
assert.equal(getDepthLayerBands(null).valid, false);

const start = getDepthParallaxOffsets(0, 10);
const end = getDepthParallaxOffsets(1, 10);
assert.deepEqual(start.far, { x: 3.5, y: 0 });
assert.deepEqual(start.middle, { x: 10, y: 0 });
assert.deepEqual(start.near, { x: 18, y: 0 });
assert.deepEqual(end.far, { x: -3.5, y: 0 });
assert.deepEqual(end.middle, { x: -10, y: 0 });
assert.deepEqual(end.near, { x: -18, y: 0 });

const vertical = getDepthParallaxOffsets(0.5, 12, 'vertical');
assert.deepEqual(vertical.near, { x: 0, y: 0 });
const clamped = getDepthParallaxOffsets(2, 5);
assert.deepEqual(clamped.middle, { x: -5, y: 0 });

console.log('Depth parallax foundation tests passed.');
