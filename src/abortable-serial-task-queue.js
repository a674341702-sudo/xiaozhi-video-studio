import { waitForSharedTask } from './wait-for-shared-task.js';

/**
 * Serialize FFmpeg exports while allowing queued callers to cancel their own
 * wait. Releasing a cancelled queue slot never interrupts the active task.
 */
export function createAbortableSerialTaskQueue() {
  let tail = Promise.resolve();

  return function enqueue(task, abortSignal) {
    const previous = tail;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    tail = previous.then(() => gate, () => gate);

    return (async () => {
      try {
        await waitForSharedTask(previous, abortSignal);
        if (abortSignal?.aborted) {
          throw new DOMException('Export aborted', 'AbortError');
        }
        return await task();
      } finally {
        release();
      }
    })();
  };
}
