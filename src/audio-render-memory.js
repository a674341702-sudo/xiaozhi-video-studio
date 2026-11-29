/** Estimate the float32 stereo OfflineAudioContext output before allocating it. */
export function getAudioRenderMemoryEstimate(duration, sampleRate = 48000, channels = 2) {
  if (!Number.isFinite(duration) || duration <= 0 ||
      !Number.isSafeInteger(sampleRate) || sampleRate <= 0 ||
      !Number.isSafeInteger(channels) || channels < 1 || channels > 2) {
    throw new Error('音频渲染内存估算参数无效，请检查视频时长后重试。');
  }
  const frames = Math.ceil(duration * sampleRate);
  const bytes = frames * channels * Float32Array.BYTES_PER_ELEMENT;
  if (!Number.isSafeInteger(frames) || frames <= 0 || !Number.isSafeInteger(bytes)) {
    throw new Error('音频时长过长，无法安全分配手机音频内存，请缩短视频后重试。');
  }
  return bytes;
}


/**
 * Estimate peak retained audio memory during export: the float32 offline mix
 * remains alive while its 16-bit WAV copy is assembled.
 */
export function getAudioExportPeakMemoryEstimate(duration, sampleRate = 48000, channels = 2) {
  const renderBytes = getAudioRenderMemoryEstimate(duration, sampleRate, channels);
  const frames = Math.ceil(duration * sampleRate);
  const wavBytes = 44 + frames * channels * 2;
  // During WAV handoff, the AudioBuffer remains live while the WAV Blob,
  // fetchFile Uint8Array, and FFmpeg virtual-filesystem copy can overlap.
  // Reserve three WAV-sized copies rather than counting only the final file.
  const wavHandoffBytes = wavBytes * 3;
  const total = renderBytes + wavHandoffBytes;
  if (!Number.isSafeInteger(wavBytes) || !Number.isSafeInteger(wavHandoffBytes) || !Number.isSafeInteger(total)) {
    throw new Error('音频导出副本过大，无法安全分配手机内存，请缩短视频或分段导出。');
  }
  return total;
}
