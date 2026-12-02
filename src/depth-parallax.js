/**
 * DOM-free depth-map helpers for the experimental 2.5D photo renderer.
 *
 * This module does not estimate depth and is not wired into production rendering.
 * It only prepares stable layer bands and camera-relative offsets once a verified
 * depth estimator supplies a depth map. A single photo still cannot reveal
 * occluded or unseen parts of a room.
 */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function finiteValues(values) {
  if (!values || typeof values.length !== 'number') return [];
  const result = [];
  for (let i = 0; i < values.length; i++) {
    const value = Number(values[i]);
    if (Number.isFinite(value)) result.push(value);
  }
  return result;
}

function quantile(sorted, fraction) {
  if (!sorted.length) return 0;
  const position = clamp(fraction, 0, 1) * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const mix = position - lower;
  return sorted[lower] * (1 - mix) + sorted[upper] * mix;
}

/**
 * Return robust one-third/two-third depth boundaries.
 * The supplied depth convention is preserved: smaller values are farther away
 * only when the caller sets nearIsHigh=true (the default).
 */
export function getDepthLayerBands(depthValues, { nearIsHigh = true } = {}) {
  const values = finiteValues(depthValues).sort((a, b) => a - b);
  if (values.length < 3) {
    return { valid: false, count: values.length, farMax: 0, nearMin: 1, nearIsHigh };
  }

  const low = quantile(values, 1 / 3);
  const high = quantile(values, 2 / 3);
  const min = values[0];
  const max = values[values.length - 1];
  const range = max - min;
  if (!(range > 1e-8)) {
    return { valid: false, count: values.length, farMax: 0, nearMin: 1, nearIsHigh };
  }

  const normalize = value => (value - min) / range;
  const first = normalize(low);
  const second = normalize(high);
  return {
    valid: true,
    count: values.length,
    farMax: nearIsHigh ? first : 1 - first,
    nearMin: nearIsHigh ? second : 1 - second,
    nearIsHigh
  };
}

/**
 * Camera translation is opposite to apparent object motion.
 * Near layers move most, far layers least, creating a restrained parallax cue.
 */
export function getDepthParallaxOffsets(progress, maxShift, direction = 'horizontal') {
  const t = clamp(Number.isFinite(Number(progress)) ? Number(progress) : 0, 0, 1);
  const rawShift = Math.max(0, Number(maxShift) || 0) * (t * 2 - 1);
  const shift = Object.is(rawShift, -0) ? 0 : rawShift;
  const axis = direction === 'vertical' ? 'y' : 'x';
  const make = factor => {
    const x = axis === 'x' ? -shift * factor : 0;
    const y = axis === 'y' ? -shift * factor : 0;
    return { x: Object.is(x, -0) ? 0 : x, y: Object.is(y, -0) ? 0 : y };
  };
  return {
    far: make(0.35),
    middle: make(1),
    near: make(1.8)
  };
}
