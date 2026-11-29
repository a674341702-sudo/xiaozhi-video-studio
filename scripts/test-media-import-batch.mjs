import assert from 'node:assert/strict';
import { importMediaBatch } from '../src/media-import-batch.js';

const files = [{ name: 'good-1.jpg' }, { name: 'broken.jpg' }, { name: 'good-2.jpg' }];
const attempted = [];
const errors = [];
const results = await importMediaBatch(
  files,
  () => true,
  async file => {
    attempted.push(file.name);
    if (file.name === 'broken.jpg') throw new Error('decode failed');
  },
  (error, file) => errors.push({ message: error.message, name: file.name })
);
assert.deepEqual(attempted, ['good-1.jpg', 'broken.jpg', 'good-2.jpg']);
assert.deepEqual(results, { imported: 2, failed: 1, skipped: 0 });
assert.deepEqual(errors, [{ message: 'decode failed', name: 'broken.jpg' }]);

let current = true;
const stopped = [];
const stopSummary = await importMediaBatch(
  files,
  () => current,
  async file => {
    stopped.push(file.name);
    current = false;
  }
);
assert.deepEqual(stopped, ['good-1.jpg']);
assert.deepEqual(stopSummary, { imported: 1, failed: 0, skipped: 2 });

const continued = await importMediaBatch(
  files.slice(0, 2),
  () => true,
  async file => { if (file.name === 'good-1.jpg') throw new Error('failed'); },
  () => { throw new Error('reporter failed'); }
);
assert.deepEqual(continued, { imported: 1, failed: 1, skipped: 0 }, 'error reporting must not break batch isolation');

console.log('Media import batch isolation tests passed.');
