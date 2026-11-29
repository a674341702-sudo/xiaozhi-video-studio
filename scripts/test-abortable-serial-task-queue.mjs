import assert from 'node:assert/strict';
import { createAbortableSerialTaskQueue } from '../src/abortable-serial-task-queue.js';

const enqueue = createAbortableSerialTaskQueue();
const events = [];
let releaseFirst;
const firstGate = new Promise(resolve => { releaseFirst = resolve; });

const first = enqueue(async () => {
  events.push('first-start');
  await firstGate;
  events.push('first-end');
  return 'first-result';
});
const cancelledController = new AbortController();
const cancelled = enqueue(async () => {
  events.push('cancelled-ran');
  return 'unexpected';
}, cancelledController.signal);
const third = enqueue(async () => {
  events.push('third');
  return 'third-result';
});

await Promise.resolve();
await Promise.resolve();
assert.deepEqual(events, ['first-start'], 'only one FFmpeg task may run at a time');
cancelledController.abort();
await assert.rejects(cancelled, error => error?.name === 'AbortError');
assert.deepEqual(events, ['first-start'], 'cancelling a queued task must not interrupt the active export');

releaseFirst();
assert.equal(await first, 'first-result');
assert.equal(await third, 'third-result');
assert.deepEqual(events, ['first-start', 'first-end', 'third'],
  'the queue must continue after a cancelled waiting task');

const failed = enqueue(async () => { throw new Error('encoder failed'); });
await assert.rejects(failed, /encoder failed/);
assert.equal(await enqueue(async () => 'recovered'), 'recovered',
  'a failed export must not poison the queue');

const preAborted = new AbortController();
preAborted.abort();
await assert.rejects(enqueue(async () => 'should not run', preAborted.signal),
  error => error?.name === 'AbortError');

console.log('Abortable FFmpeg export queue tests passed.');
