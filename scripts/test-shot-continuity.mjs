import assert from 'node:assert/strict';
import { getShotTransitionDuration } from '../src/shot-continuity.js';

const still = { currentMediaType: 'image', nextMediaType: 'image', hasNextShot: true };
const duration = (currentRole, nextRole, extra = {}) => getShotTransitionDuration({
  ...still, currentShot: { role: currentRole }, nextShot: { role: nextRole }, ...extra
});

assert.equal(duration('房间全景', '客房环境'), 0.18,
  'shots in the same interior should use a restrained dissolve');
assert.equal(duration('门店外观', '房间全景'), 0.18,
  'venue-to-interior establishing shots should connect');
assert.equal(duration('门店外观', '周边道路'), 0.14,
  'venue-to-surroundings establishing shots should connect');
assert.equal(duration('房间全景', '客房窗景'), 0.14,
  'a room should bridge naturally into its window view');
assert.equal(duration('阳台景观', '周边道路'), 0.12,
  'a view should bridge into the wider surroundings');
assert.equal(duration('床品细节', '卫浴设施细节'), 0,
  'product and facility detail shots should retain crisp cuts');
assert.equal(duration('房间全景', '客房窗景', {
  currentMediaType: 'video'
}), 0, 'mixed video transitions should not be changed by still-image rules');
assert.equal(duration('房间全景', '客房窗景', {
  currentShot: { role: '房间全景', transition_out: 'crossfade' }
}), 0.28, 'an explicit director dissolve must retain priority');
assert.equal(duration('房间全景', '客房窗景', { hasNextShot: false }), 0,
  'the final shot must not reserve an outgoing transition');

console.log('Spatial shot transition continuity tests passed.');
