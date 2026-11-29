import assert from 'node:assert/strict';
import { getLocalStorageCapacityWarning, getLocalStorageFailureMessage } from '../src/local-storage-diagnostics.js';

const capacityWarning = await getLocalStorageCapacityWarning(
  80 * 1024 * 1024,
  { usage: 450 * 1024 * 1024, quota: 500 * 1024 * 1024 }
);
assert.match(capacityWarning, /剩余空间约 50(?:\.0)? MB/);
assert.match(capacityWarning, /项目素材约 80(?:\.0)? MB/);

const enoughCapacity = await getLocalStorageCapacityWarning(
  80 * 1024 * 1024,
  { usage: 100 * 1024 * 1024, quota: 500 * 1024 * 1024 }
);
assert.equal(enoughCapacity, null);

const unknownCapacity = await getLocalStorageCapacityWarning(1024, {});
assert.equal(unknownCapacity, null);

const quota = await getLocalStorageFailureMessage(
  { name: 'QuotaExceededError', message: 'The quota has been exceeded' },
  { usage: 95 * 1024 * 1024, quota: 100 * 1024 * 1024 }
);
assert.match(quota, /存储空间可能不足/);
assert.match(quota, /剩余空间约 5(?:\.0)? MB/);
assert.match(quota, /完整项目包/);

const lowSpace = await getLocalStorageFailureMessage(
  { name: 'UnknownError', message: 'write failed' },
  { usage: 480 * 1024 * 1024, quota: 500 * 1024 * 1024 }
);
assert.match(lowSpace, /剩余空间约 20(?:\.0)? MB/);

const generic = await getLocalStorageFailureMessage(
  { name: 'UnknownError', message: 'transaction aborted' },
  { usage: 10 * 1024 * 1024, quota: 500 * 1024 * 1024 }
);
assert.match(generic, /transaction aborted/);
assert.match(generic, /剩余空间约 490 MB/);

const noEstimate = await getLocalStorageFailureMessage(
  { name: 'QuotaExceededError', message: '' },
  null
);
assert.match(noEstimate, /存储空间可能不足/);

console.log('Local storage quota diagnostics tests passed.');
