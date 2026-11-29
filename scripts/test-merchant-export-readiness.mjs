import assert from 'node:assert/strict';
import { getMerchantExportReadiness } from '../src/merchant-export-readiness.js';

const ready = getMerchantExportReadiness({
  clips: [{ type: 'image', startTime: 0, duration: 5 }],
  duration: 5, width: 720, height: 1280
});
assert.deepEqual(ready, { ready: true, reason: '' });

for (const composition of [
  null,
  {},
  { clips: [], duration: 0, width: 720, height: 1280 },
  { clips: [{ type: 'audio', startTime: 0, duration: 5 }], duration: 5, width: 720, height: 1280 },
  { clips: [{ type: 'text', startTime: 0, duration: 5 }], duration: 5, width: 720, height: 1280 },
  { clips: [{ type: 'video', startTime: 0, duration: 0 }], duration: 5, width: 720, height: 1280 },
  { clips: [{ type: 'video', startTime: 0, duration: 5 }], duration: 0, width: 720, height: 1280 },
  { clips: [{ type: 'video', startTime: 0, duration: 5 }], duration: 5, width: 0, height: 1280 }
]) {
  assert.equal(getMerchantExportReadiness(composition).ready, false);
}
assert.match(getMerchantExportReadiness({ clips: [], duration: 0 }).reason, /上传照片或视频/);
console.log('Merchant export readiness tests passed.');

for (const composition of [
  { clips: [{ type: 'image', startTime: 0, duration: 5 }], duration: 5, width: Infinity, height: 1280 },
  { clips: [{ type: 'image', startTime: 0, duration: 5 }], duration: 5, width: 720, height: NaN },
  { clips: [{ type: 'image', startTime: 0, duration: 5 }], duration: 5, width: 99, height: 1280 },
  { clips: [{ type: 'image', startTime: 86400, duration: 1 }], duration: 5, width: 720, height: 1280 },
  { clips: [{ type: 'video', startTime: 1e308, duration: 1e308 }], duration: 5, width: 720, height: 1280 }
]) {
  assert.equal(getMerchantExportReadiness(composition).ready, false,
    'merchant export preflight must reject non-finite or out-of-range dimensions and clip times');
}
assert.equal(getMerchantExportReadiness({
  clips: [{ type: 'video', startTime: 2, duration: 3 }],
  duration: 5, width: 720, height: 1280
}).ready, true);
