import assert from 'node:assert/strict';
import { createIndexedDbOpenHandlers } from '../src/indexeddb-open-handlers.js';

let resolved;
let rejected;
let rejectCount = 0;
const pending = new Promise((resolve, reject) => {
  const handlers = createIndexedDbOpenHandlers(
    value => { resolved = value; resolve(value); },
    error => { rejected = error; rejectCount++; reject(error); }
  );
  handlers.blocked();
  const lateDatabase = { closed: false, close() { this.closed = true; } };
  handlers.success(lateDatabase);
  assert.equal(lateDatabase.closed, true);
  handlers.error(new Error('late error'));
});
await assert.rejects(pending, /本机存储正在被其他页面占用/);
assert.equal(resolved, undefined);
assert.match(rejected.message, /其他页面占用/);
assert.equal(rejectCount, 1);

let successDatabase;
const successful = new Promise((resolve, reject) => {
  const handlers = createIndexedDbOpenHandlers(resolve, reject);
  successDatabase = { closed: false, close() { this.closed = true; } };
  handlers.success(successDatabase);
  handlers.error(new Error('late error'));
});
assert.equal(await successful, successDatabase);
assert.equal(successDatabase.closed, false);

const failed = new Promise((resolve, reject) => {
  const handlers = createIndexedDbOpenHandlers(resolve, reject);
  handlers.error(new Error('open failed'));
  handlers.blocked();
});
await assert.rejects(failed, /open failed/);

console.log('IndexedDB open lifecycle tests passed.');
