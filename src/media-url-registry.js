/**
 * Track object URLs by clip identity while allowing multiple clips to share
 * one source URL (for example, split or duplicated timeline clips).
 */
export function createMediaUrlRegistry(releaseUrl) {
  const urlsByClip = new Map();
  const clipReferencesByUrl = new Map();

  function releaseIfUnused(url) {
    if (!url || clipReferencesByUrl.has(url)) return;
    try { releaseUrl?.(url); } catch (_) {}
  }

  function register(clipId, objectUrl) {
    if (clipId === undefined || clipId === null) return;
    const nextUrl = objectUrl || null;
    const previousUrl = urlsByClip.get(clipId) || null;
    if (previousUrl === nextUrl) return;

    if (previousUrl) {
      const references = clipReferencesByUrl.get(previousUrl) || 0;
      if (references <= 1) clipReferencesByUrl.delete(previousUrl);
      else clipReferencesByUrl.set(previousUrl, references - 1);
    }

    if (nextUrl) {
      urlsByClip.set(clipId, nextUrl);
      clipReferencesByUrl.set(nextUrl, (clipReferencesByUrl.get(nextUrl) || 0) + 1);
    } else {
      urlsByClip.delete(clipId);
    }

    releaseIfUnused(previousUrl);
  }

  function sync(references = []) {
    const next = new Map();
    for (const reference of references) {
      if (!reference || reference.ownerId === undefined || reference.ownerId === null) continue;
      if (!reference.url) continue;
      next.set(reference.ownerId, reference.url);
    }

    const previousUrls = new Set(clipReferencesByUrl.keys());
    urlsByClip.clear();
    clipReferencesByUrl.clear();
    for (const [ownerId, url] of next) {
      urlsByClip.set(ownerId, url);
      clipReferencesByUrl.set(url, (clipReferencesByUrl.get(url) || 0) + 1);
    }
    for (const url of previousUrls) releaseIfUnused(url);
    return urlsByClip.size;
  }

  function releaseAll() {
    const urls = [...clipReferencesByUrl.keys()];
    urlsByClip.clear();
    clipReferencesByUrl.clear();
    for (const url of urls) releaseIfUnused(url);
    return urls.length;
  }

  return {
    register,
    sync,
    releaseAll,
    get size() { return urlsByClip.size; },
    get uniqueUrlCount() { return clipReferencesByUrl.size; }
  };
}
