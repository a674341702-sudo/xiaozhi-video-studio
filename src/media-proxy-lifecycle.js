/**
 * Attach an asynchronously generated proxy only while its source clip still
 * belongs to the active composition. Undo may recreate the clip with the same
 * id and source URL, so object identity is intentionally not required.
 */
export function applyGeneratedProxy(composition, clipId, sourceUrl, proxyUrl, onCompositionChanged, proxyState = 'ready') {
  const currentClip = composition?.getClip?.(clipId);
  if (!currentClip || currentClip.src !== sourceUrl) {
    return false;
  }

  // Mobile/tablet proxy generation deliberately returns the original URL.
  // Do not mark that as a ready proxy or store a redundant source reference.
  if (proxyUrl === sourceUrl) {
    currentClip.proxySrc = null;
    currentClip.proxyState = proxyState === 'failed' || proxyState === 'skipped-mobile' ? proxyState : 'skipped';
    onCompositionChanged?.();
    return true;
  }

  currentClip.proxySrc = proxyUrl;
  currentClip.proxyState = 'ready';
  onCompositionChanged?.();
  return true;
}
