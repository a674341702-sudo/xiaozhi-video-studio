/**
 * Detach media elements that leave the active composition while keeping their
 * source URLs intact for undo/redo snapshots.
 */
export function releaseDetachedMediaElements(currentClips, nextClips = []) {
  const nextSources = new Map((nextClips || []).map(clip => [clip.id, clip.src]));
  let released = 0;
  for (const clip of currentClips || []) {
    if ((nextSources.has(clip.id) && nextSources.get(clip.id) === clip.src) || !clip.element) continue;
    const element = clip.element;
    try { element.pause?.(); } catch (_) {}
    try {
      if (typeof element.removeAttribute === 'function') element.removeAttribute('src');
      else if ('src' in element) element.src = '';
    } catch (_) {}
    try { element.load?.(); } catch (_) {}
    clip.element = null;
    released++;
  }
  return released;
}
