/**
 * Hide an expired mobile download link and release every reference it owns.
 * Each DOM operation is isolated: one embedded-browser failure must not leave
 * the click closure retaining the completed MP4 Blob.
 */
export function cleanupExportDownloadFallback(element) {
  if (!element) return;
  try { element.hidden = true; } catch (_) {}
  try { element.removeAttribute('href'); } catch (_) {}
  try { element.removeAttribute('download'); } catch (_) {}
  try { element.onclick = null; } catch (_) {}
}

/**
 * Cancel the previous expiry callback without allowing a broken timer API to
 * prevent the caller from clearing the fallback's DOM references.
 */
export function clearExportDownloadFallbackTimer(timer, clearTimeoutFn = clearTimeout) {
  if (timer !== null && timer !== undefined) {
    try { clearTimeoutFn(timer); } catch (_) {}
  }
  return null;
}

/**
 * Start a fresh export by retiring both the old timer and its old Blob-holding
 * fallback link. The caller stores the returned null timer handle.
 */
export function resetExportDownloadFallback(element, timer, clearTimeoutFn = clearTimeout) {
  clearExportDownloadFallbackTimer(timer, clearTimeoutFn);
  cleanupExportDownloadFallback(element);
  return null;
}
