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
    return file.name;
  },
  (error, file) => errors.push({ message: error.message, name: file.name })
);
assert.deepEqual(attempted, ['good-1.jpg', 'broken.jpg', 'good-2.jpg']);
assert.deepEqual(results.map(item => item.status), ['fulfilled', 'rejected', 'fulfilled']);
assert.deepEqual(errors, [{ message: 'decode failed', name: 'broken.jpg' }]);

let current = true;
const stopped = [];
await importMediaBatch(
  files,
  () => current,
  async file => {
    stopped.push(file.name);
    current = false;
  }
);
assert.deepEqual(stopped, ['good-1.jpg'], 'stale batches must stop before the next file');

const reportingFailure = [];
const continued = await importMediaBatch(
  files.slice(0, 2),
  () => true,
  async file => { if (file.name === 'good-1.jpg') throw new Error('failed'); return 'ok'; },
  () => { throw new Error('reporter failed'); }
);
reportingFailure.push(...continued.map(item => item.status));
assert.deepEqual(reportingFailure, ['rejected', 'fulfilled'], 'error reporting must not break batch isolation');

console.log('Media import batch isolation tests passed.');
