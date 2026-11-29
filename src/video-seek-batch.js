/**
 * Run one frame's concurrent media seeks as a cancellable batch.
 * If one clip fails, abort the remaining seeks immediately so they release
 * their event listeners, timers and pending frame callbacks.
 */
export async function runAbortableVideoSeekBatch(seekTasks, parentSignal) {
  if (!Array.isArray(seekTasks) || seekTasks.length === 0) return;
  const controller = new AbortController();
  const abortFromParent = () => controller.abort();
  if (parentSignal?.aborted) controller.abort();
  else parentSignal?.addEventListener('abort', abortFromParent, { once: true });

  try {
    if (controller.signal.aborted) {
      throw new DOMException('Export aborted', 'AbortError');
    }
    await Promise.all(seekTasks.map(task => task(controller.signal)));
  } catch (error) {
    controller.abort();
    throw error;
  } finally {
    parentSignal?.removeEventListener('abort', abortFromParent);
  }
}
