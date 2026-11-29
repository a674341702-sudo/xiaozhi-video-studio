/** Delete temporary files from the exact FFmpeg worker that created them. */
export async function cleanupFFmpegFiles(instance, fileList = []) {
  if (!instance || !Array.isArray(fileList)) return [];
  const failedFiles = [];
  for (const name of fileList) {
    try {
      if (typeof instance.deleteFile !== 'function') {
        throw new Error('FFmpeg virtual filesystem does not expose deleteFile.');
      }
      await instance.deleteFile(name);
    } catch (_) {
      failedFiles.push(name);
    }
  }
  return failedFiles;
}
