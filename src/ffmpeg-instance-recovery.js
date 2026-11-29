/**
 * Retire a failed FFmpeg worker without clearing a newer replacement instance.
 * Termination is best-effort because a crashed worker may already be gone.
 */
export function invalidateFFmpegInstance(instance, isCurrent, resetCurrent) {
  if (!instance) return false;
  try { instance.terminate?.(); } catch (_) {}
  if (typeof isCurrent === 'function' && isCurrent()) {
    if (typeof resetCurrent === 'function') resetCurrent();
    return true;
  }
  return false;
}
