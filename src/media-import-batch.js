/**
 * Imports a selected batch sequentially while isolating individual file failures.
 * A cancelled/stale batch stops immediately; ordinary file failures do not
 * prevent later files in the same selection from being attempted.
 */
export async function importMediaBatch(files, isCurrent, importOne, onError = () => {}) {
  const results = [];
  for (const file of files) {
    if (!isCurrent()) break;
    try {
      results.push({ file, status: 'fulfilled', value: await importOne(file) });
    } catch (error) {
      results.push({ file, status: 'rejected', reason: error });
      try {
        onError(error, file);
      } catch {
        // Reporting a single-file failure must not abort the remaining batch.
      }
    }
  }
  return results;
}
