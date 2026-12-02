import assert from 'node:assert/strict';
import { applyDirectorStoryboard } from '../src/director-storyboard.js';

const fallbackShotPlan = [
  { role: '门店亮相', caption: '欢迎光临', tip: '展示门头' },
  { role: '产品展示', caption: '特色产品', tip: '展示产品' },
  { role: '环境展示', caption: '舒适环境', tip: '展示环境' }
];
const fallbackAssignments = [
  { fileIndex: 0, shotIndex: 0 },
  { fileIndex: 1, shotIndex: 1 },
  { fileIndex: 2, shotIndex: 2 }
];

const directed = applyDirectorStoryboard({
  storyboard: [
    { asset_index: 2, role: '房间全景', caption: '宽敞舒适的客房', motion: 'pan_left_to_right', transition_out: 'crossfade', focus_x: 0.72, focus_y: 0.4 },
    { asset_index: 0, role: '外观位置', caption: '酒店外观' },
    { asset_index: 1, role: '设施细节', caption: '精致卫浴细节' }
  ],
  fallbackShotPlan,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(directed.applied, true);
assert.equal(directed.reordered, true);
assert.deepEqual(directed.orderedAssignments, [
  { fileIndex: 2, shotIndex: 0 },
  { fileIndex: 0, shotIndex: 1 },
  { fileIndex: 1, shotIndex: 2 }
]);
assert.equal(directed.shotPlan[0].role, '房间全景');
assert.equal(directed.shotPlan[0].motion, 'pan_left_to_right');
assert.equal(directed.shotPlan[0].transition_out, 'crossfade');
assert.deepEqual(directed.shotPlan[0].focus, { x: 0.72, y: 0.4 });
assert.equal(directed.shotPlan[1].transition_out, 'cut');
assert.equal(directed.shotPlan[2].caption, '精致卫浴细节');
assert.equal(fallbackShotPlan[0].role, '门店亮相', 'input plan must not be mutated');

const partial = applyDirectorStoryboard({
  storyboard: [{ asset_index: 1, role: '房间全景' }],
  fallbackShotPlan,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(partial.applied, true);
assert.equal(partial.reordered, false);
assert.deepEqual(partial.orderedAssignments, fallbackAssignments);
assert.equal(partial.shotPlan[0].role, '房间全景');

const duplicate = applyDirectorStoryboard({
  storyboard: [
    { asset_index: 0, role: '门头' },
    { asset_index: 0, role: '客房' },
    { asset_index: 2, role: '设施' }
  ],
  fallbackShotPlan,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(duplicate.reordered, false);
assert.deepEqual(duplicate.orderedAssignments, fallbackAssignments);

const invalid = applyDirectorStoryboard({
  storyboard: [{ asset_index: 99, role: '不可信镜头' }],
  fallbackShotPlan,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(invalid.reordered, false);
assert.deepEqual(invalid.orderedAssignments, fallbackAssignments);

const absent = applyDirectorStoryboard({
  storyboard: null,
  fallbackShotPlan,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(absent.applied, false);
assert.deepEqual(absent.shotPlan, fallbackShotPlan);

console.log('Director storyboard tests passed');
