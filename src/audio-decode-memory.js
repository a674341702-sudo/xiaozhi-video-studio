/** Estimate decoded PCM source buffers retained while the offline mix is rendered. */
export function getDecodedAudioMemoryBytes(buffer) {
  const channels = Number(buffer?.numberOfChannels);
  const length = Number(buffer?.length);
  if (!Number.isSafeInteger(channels) || channels < 1 || channels > 32 ||
      !Number.isSafeInteger(length) || length <= 0) {
    throw new Error('音频解码数据尺寸无效，无法安全继续导出。');
  }
  const bytes = channels * length * Float32Array.BYTES_PER_ELEMENT;
  if (!Number.isSafeInteger(bytes) || bytes <= 0) {
    throw new Error('音频解码数据过大，无法安全继续导出。');
  }
  return bytes;
}

/** Keep decoded source buffers within a reserved share of the mobile export budget. */
export function assertDecodedAudioMemoryBudget(currentBytes, nextBytes, maxBytes) {
  if (!Number.isSafeInteger(currentBytes) || currentBytes < 0 ||
      !Number.isSafeInteger(nextBytes) || nextBytes <= 0 ||
      !Number.isSafeInteger(maxBytes) || maxBytes <= 0 ||
      nextBytes > Number.MAX_SAFE_INTEGER - currentBytes) {
    throw new Error('音频解码内存预算参数无效，请检查素材后重试。');
  }
  const total = currentBytes + nextBytes;
  if (!Number.isSafeInteger(total) || total > maxBytes) {
    const used = Math.round(currentBytes / 1024 / 1024);
    const limit = Math.round(maxBytes / 1024 / 1024);
    throw new Error(`音频解码后累计约 ${used} MB，已达到手机导出内存保护上限（${limit} MB）。请减少音频轨道、缩短音频或分段导出。`);
  }
  return total;
}
