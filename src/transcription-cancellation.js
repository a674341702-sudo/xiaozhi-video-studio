export function createTranscriptionCancellation() {
  let cancelled = false;
  return {
    cancel() { cancelled = true; },
    isCancelled() { return cancelled; },
    reset() { cancelled = false; }
  };
}
