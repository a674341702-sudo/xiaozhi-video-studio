import assert from 'node:assert/strict';
import { createAbortableSerialTaskQueue } from '../src/abortable-serial-task-queue.js';
import { readFile } from 'node:fs/promises';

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

const workerSource = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
assert.match(workerSource, /const enqueueFFmpegExport = createAbortableSerialTaskQueue\(\)/,
  'the FFmpeg worker must own one module-wide export queue');
assert.match(workerSource, /async function exportCompositionInternal\([\s\S]*?await cleanupFiles\(inputFiles, exportFFmpeg\)/,
  'the queued internal task must include FFmpeg file cleanup before releasing the queue');
assert.match(workerSource, /export function exportComposition\([\s\S]*?return enqueueFFmpegExport\([\s\S]*?exportCompositionInternal\(composition, canvasPreview, onProgress, abortSignal, options\),\s*abortSignal\s*\)/,
  'every public export must enter the shared serial queue and pass its cancellation signal');
