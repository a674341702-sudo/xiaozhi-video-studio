/**
 * Imports a selected batch sequentially while isolating individual file failures.
 * Keep only numeric counters so completed File/clip/error objects are not retained
 * for the lifetime of a large batch on memory-constrained mobile devices.
 */
export async function importMediaBatch(files, isCurrent, importOne, onError = () => {}) {
  const summary = { imported: 0, failed: 0, skipped: 0 };
  for (let index = 0; index < files.length; index += 1) {
    if (!isCurrent()) {
      summary.skipped += files.length - index;
      break;
    }
    const file = files[index];
    try {
      const result = await importOne(file);
      if (result === null || result === undefined || result === false) {
        summary.failed += 1;
        continue;
      }
      summary.imported += 1;
    } catch (error) {
      summary.failed += 1;
      try {
        onError(error, file);
      } catch {
        // Reporting a single-file failure must not abort the remaining batch.
      }
    }
  }
  return summary;
}
