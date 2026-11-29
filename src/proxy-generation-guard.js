/** Return whether an async proxy task still owns the cache entry for its source. */
export function isCurrentProxyGeneration(cache, sourceUrl, generationEntry) {
  return cache.get(sourceUrl) === generationEntry;
}

/**
 * Share one in-flight proxy task for every clip using the same source URL.
 * The entry is installed before the task starts, so concurrent callers always
 * receive the same promise rather than observing a null, unfinished URL.
 */
export function getOrCreateProxyTask(cache, sourceUrl, createTask) {
  const existing = cache.get(sourceUrl);
  if (existing) {
    if (existing.state === 'generating' && existing.promise) return existing.promise;
    return Promise.resolve(existing.url);
  }

  const entry = { state: 'generating', url: null, promise: null };
  cache.set(sourceUrl, entry);
  const promise = Promise.resolve().then(() => createTask(entry));
  entry.promise = promise;
  return promise;
}
