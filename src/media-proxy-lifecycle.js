/**
 * Attach an asynchronously generated proxy only while its source clip still
 * belongs to the active composition. Undo may recreate the clip with the same
 * id and source URL, so object identity is intentionally not required.
 */
export function applyGeneratedProxy(composition, clipId, sourceUrl, proxyUrl, revokeProxy, onCompositionChanged) {
  const currentClip = composition?.getClip?.(clipId);
  if (!currentClip || currentClip.src !== sourceUrl) {
    revokeProxy(sourceUrl);
    return false;
  }

  currentClip.proxySrc = proxyUrl;
  currentClip.proxyState = 'ready';
  onCompositionChanged?.();
  return true;
}
