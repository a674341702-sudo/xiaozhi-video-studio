/** Track cumulative encoded media bytes before copying more input into FFmpeg WASM memory. */
export function assertFrameMemoryBudget(currentBytes, nextBytes, maxBytes) {
  if (!Number.isSafeInteger(currentBytes) || currentBytes < 0 ||
      !Number.isSafeInteger(nextBytes) || nextBytes <= 0 ||
      !Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
    throw new Error('导出帧数据大小无效，请检查素材后重试。');
  }
  if (nextBytes > Number.MAX_SAFE_INTEGER - currentBytes) {
    throw new Error('导出帧数据大小无效，请检查素材后重试。');
  }
  const total = currentBytes + nextBytes;
  if (!Number.isSafeInteger(total) || total > maxBytes) {
    const used = Math.round(currentBytes / 1024 / 1024);
    const limit = Math.round(maxBytes / 1024 / 1024);
    throw new Error(`视频与音频素材累计约 ${used} MB，已达到导出内存保护上限（${limit} MB）。请缩短视频、降低画质或分段导出。`);
  }
  return total;
}


/** Guard the MP4 handoff while WASM output, readback bytes, and Blob storage overlap. */
export function assertMp4OutputPeakMemoryBudget(retainedInputBytes, mp4Bytes, maxBytes) {
  if (!Number.isSafeInteger(retainedInputBytes) || retainedInputBytes < 0 ||
      !Number.isSafeInteger(mp4Bytes) || mp4Bytes <= 0 ||
      !Number.isSafeInteger(maxBytes) || maxBytes <= 0 ||
      mp4Bytes > Math.floor(Number.MAX_SAFE_INTEGER / 3)) {
    throw new Error('MP4 导出数据大小无效，请重新导出。');
  }
  const outputPeakBytes = mp4Bytes * 3;
  if (retainedInputBytes > Number.MAX_SAFE_INTEGER - outputPeakBytes ||
      retainedInputBytes + outputPeakBytes > maxBytes) {
    const used = Math.round((retainedInputBytes + outputPeakBytes) / 1024 / 1024);
    const limit = Math.round(maxBytes / 1024 / 1024);
    throw new Error(`MP4 成品交接预计需要约 ${used} MB 内存，超过手机导出保护上限（${limit} MB）。请降低分辨率、缩短视频或分段导出。`);
  }
  return retainedInputBytes + outputPeakBytes;
}
