/**
 * Wait for media readiness, but stop promptly when its import generation is cancelled.
 * Cancellation is polled because the browser media element has no native abort event.
 */
export function waitForMediaReady(element, readyCheck, readyEvent, timeoutMs = 15000, isCancelled = () => false) {
  if (isCancelled()) return Promise.resolve(false);
  if (readyCheck()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    let timeout;
    let cancellationPoll;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearInterval(cancellationPoll);
      element.removeEventListener(readyEvent, onReady);
      element.removeEventListener('error', onError);
      resolve(ready);
    };
    const onReady = () => finish(true);
    const onError = () => finish(false);
    element.addEventListener(readyEvent, onReady, { once: true });
    element.addEventListener('error', onError, { once: true });
    timeout = setTimeout(() => finish(false), timeoutMs);
    cancellationPoll = setInterval(() => {
      if (isCancelled()) finish(false);
      else if (readyCheck()) finish(true);
    }, 50);
    if (isCancelled()) finish(false);
    else if (readyCheck()) finish(true);
  });
}
