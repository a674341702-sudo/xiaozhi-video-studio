/**
 * Stop and detach a media element when restoring a saved project fails.
 * The caller owns revoking the corresponding object URL.
 */
export function cleanupRestoredMediaElement(element) {
  if (!element) return false;
  try { element.pause?.(); } catch (_) {}
  try {
    if (typeof element.removeAttribute === 'function') element.removeAttribute('src');
    else if ('src' in element) element.src = '';
  } catch (_) {}
  try { element.load?.(); } catch (_) {}
  return true;
}
