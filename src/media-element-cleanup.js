/** 
 * Release a media element and its temporary object URL when an import fails
 * or is cancelled before the element becomes part of the composition.
 */
export function cleanupFailedMediaElement(element, objectUrl, mediaType = 'media') {
  if (element) {
    if (mediaType === 'audio' || mediaType === 'video') {
      try { element.pause?.(); } catch (_) {}
    }
    try {
      if (typeof element.removeAttribute === 'function') element.removeAttribute('src');
      else if ('src' in element) element.src = '';
    } catch (_) {}
    try { element.load?.(); } catch (_) {}
  }
  if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try { URL.revokeObjectURL(objectUrl); } catch (_) {}
  }
}

/**
 * Construct a media element after allocating its object URL. If the browser
 * rejects element construction, immediately release the URL before bubbling
 * the original error to the import batch.
 */
export function createMediaElementSafely(createElement, objectUrl, mediaType = 'media') {
  try {
    return createElement();
  } catch (error) {
    cleanupFailedMediaElement(null, objectUrl, mediaType);
    throw error;
  }
}

/**
 * Add a decoded media element to the composition transactionally.
 * If the composition rejects the clip, release the element and its object URL.
 */
export function addMediaClipSafely(composition, clipOptions) {
  try {
    return composition.addClip(clipOptions);
  } catch (error) {
    cleanupFailedMediaElement(clipOptions?.element, clipOptions?.src, clipOptions?.type);
    throw error;
  }
}
