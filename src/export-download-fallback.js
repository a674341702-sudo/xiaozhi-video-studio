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
