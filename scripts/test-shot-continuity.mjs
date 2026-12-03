import assert from 'node:assert/strict';
import { getShotTransitionDuration } from '../src/shot-continuity.js';

const hotelShot = { role: '酒店客房环境' };
const stillHotel = {
  hasNextShot: true,
  currentShot: hotelShot,
  nextShot: hotelShot,
  currentMediaType: 'image',
  nextMediaType: 'image',
  currentIsHotelSpatial: true,
  nextIsHotelSpatial: true
};
assert.equal(getShotTransitionDuration(stillHotel), 0.22, '相邻客房照片保留空间柔和转场');
assert.equal(getShotTransitionDuration({ ...stillHotel, currentMediaType: 'video' }), 0, '视频源不能因转场被延长');
assert.equal(getShotTransitionDuration({ ...stillHotel, nextMediaType: 'video' }), 0, '照片切入视频不延长照片或视频源');
assert.equal(getShotTransitionDuration({ ...stillHotel, currentShot: { ...hotelShot, transition_out: 'crossfade' }, currentMediaType: 'video' }), 0, '显式交叉淡化也不能越过视频源边界');
assert.equal(getShotTransitionDuration({ ...stillHotel, currentShot: { ...hotelShot, transition_out: 'crossfade' } }), 0.28, '照片显式交叉淡化保留');
assert.equal(getShotTransitionDuration({ ...stillHotel, hasNextShot: false }), 0, '最后一个镜头不添加出场转场');
console.log('Shot continuity source-boundary tests passed.');
