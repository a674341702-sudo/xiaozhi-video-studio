import { downloadBlob } from './download-blob.js';
export { downloadBlob } from './download-blob.js';
import { createAudioMasterBus } from './audio-master-bus.js';
/**
 * High-Quality Offline FFmpeg Composition Exporter
 * Renders composition frames headlessly and mixes audio tracks via Web Audio,
 * then muxes video + audio using FFmpeg WebAssembly.
 */
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { evaluateKeyframes } from './keyframes.js';
import { appendBoundedExportLog } from './export-log-buffer.js';
import { captureCanvasBlob } from './abortable-canvas-blob.js';
import { waitForSharedTask } from './wait-for-shared-task.js';
import { createAbortableSerialTaskQueue } from './abortable-serial-task-queue.js';
import { getExportableVideoClips } from './export-video-clips.js';
import { releaseRenderedAudioNodes } from './audio-node-cleanup.js';
import { validateExportSettings } from './export-settings.js';
import { cleanupFFmpegFiles } from './ffmpeg-file-cleanup.js';
import { invalidateFFmpegInstance } from './ffmpeg-instance-recovery.js';
import { loadFFmpegCoreWithTemporaryWasmUrl } from './ffmpeg-core-loader.js';
import { trackExportFile } from './export-file-tracker.js';
import { assertFrameMemoryBudget, assertMp4OutputPeakMemoryBudget } from './export-frame-budget.js';
import { validateMp4Output } from './mp4-output-validation.js';
import { getDefaultExportFrameBudget } from './export-memory-budget.js';
import { getAudioRenderMemoryEstimate, getAudioExportPeakMemoryEstimate } from './audio-render-memory.js';
import { getDecodedAudioMemoryBytes, assertDecodedAudioMemoryBudget, getDecodedAudioMemoryBudget } from './audio-decode-memory.js';
import { runAbortableVideoSeekBatch } from './video-seek-batch.js';

let ffmpeg = null;
let ffmpegLoaded = false;
let ffmpegLoadPromise = null;
const enqueueFFmpegExport = createAbortableSerialTaskQueue();

/** Preserve cancellation semantics across nested audio/export error handlers. */
export function rethrowExportAbort(error) {
  if (error?.name === 'AbortError') throw error;
}

function reportFFmpegProgress(onProgress, ...args) {
  if (typeof onProgress !== 'function') return;
  try {
    onProgress(...args);
  } catch (error) {
    // UI progress reporting must never invalidate a healthy FFmpeg instance.
    console.warn('FFmpeg progress callback failed:', error);
  }
}

const CORE_FILES = ['ffmpeg-core.js', 'ffmpeg-core.wasm'];

function resolveCoreUrl(filename) {
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const normalized = base.endsWith('/') ? base : `${base}/`;
  return `${normalized}ffmpeg-core/${filename}`;
}

/**
 * Loads FFmpeg WASM instance, preferring self-hosted core files.
 */
export async function loadFFmpeg(onProgress, abortSignal) {
  if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
  if (ffmpegLoaded && ffmpeg) return ffmpeg;

  // The shared WASM initialization must outlive any one caller. Each caller
  // can cancel its own wait without terminating the worker for other waiters.
  if (!ffmpegLoadPromise) {
    reportFFmpegProgress(onProgress, 0);
    const pending = loadFFmpegInternal();
    ffmpegLoadPromise = pending;
    // Clear the shared slot only when initialization itself settles, not when
    // an individual caller stops waiting for it.
    pending.then(
      () => { if (ffmpegLoadPromise === pending) ffmpegLoadPromise = null; },
      () => { if (ffmpegLoadPromise === pending) ffmpegLoadPromise = null; }
    );
  }

  const instance = await waitForSharedTask(ffmpegLoadPromise, abortSignal);
  if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
  reportFFmpegProgress(onProgress, 100);
  return instance;
}

async function loadFFmpegInternal() {
  if (ffmpegLoaded && ffmpeg) return ffmpeg;

  const instance = new FFmpeg();
  ffmpeg = instance;
  ffmpegLoaded = false;

  try {
    // Keep listener registration and progress reporting inside the cleanup boundary:
    // either can throw in an embedded browser or from a caller-provided callback.
    instance.on('log', ({ message }) => {
      console.log('[ffmpeg]', message);
    });

    try {
      const coreURL = new URL(resolveCoreUrl('ffmpeg-core.js'), window.location.href).href;
      await loadFFmpegCoreWithTemporaryWasmUrl({
        instance,
        coreURL,
        createWasmUrl: () => toBlobURL(resolveCoreUrl('ffmpeg-core.wasm'), 'application/wasm'),
        revokeObjectURL: url => URL.revokeObjectURL(url),
      });
      if (ffmpeg !== instance) {
        throw new Error('FFmpeg instance was replaced during initialization.');
      }
      ffmpegLoaded = true;
      return instance;
    } catch (err) {
      console.error('本地 FFmpeg 核心文件加载失败；已禁用境外 CDN 备用下载。', err);
      throw new Error('本地视频导出组件加载失败。请刷新页面后重试；如果仍失败，请联系小智检查站点资源部署。');
    }
  } catch (err) {
    // Always retire this initialization's worker, even if another instance
    // replaced it while an asynchronous core load was still settling.
    try { instance.terminate(); } catch (_) {}
    if (ffmpeg === instance) {
      ffmpeg = null;
      ffmpegLoaded = false;
    }
    const msg = err?.message || String(err) || 'Unknown error';
    throw new Error(`FFmpeg load failed: ${msg}`);
  }
}

export function isFFmpegLoaded() {
  return ffmpegLoaded;
}

async function cleanupFiles(fileList, instance = ffmpeg) {
  const failedFiles = await cleanupFFmpegFiles(instance, fileList);
  if (failedFiles.length > 0) {
    // A failed virtual-filesystem deletion may retain WASM memory. Retire only
    // the worker that owned these files so the next export starts clean.
    invalidateFFmpegInstance(instance, () => ffmpeg === instance, () => {
      ffmpeg = null;
      ffmpegLoaded = false;
    });
  }
}

export function readFileAsArrayBuffer(file, abortSignal) {
  return new Promise((resolve, reject) => {
    if (abortSignal?.aborted) {
      reject(new DOMException('Export aborted', 'AbortError'));
      return;
    }
    const reader = new FileReader();
    const cleanup = () => abortSignal?.removeEventListener('abort', onAbort);
    const onAbort = () => {
      try { reader.abort(); } catch (_) {}
      cleanup();
      reject(new DOMException('Export aborted', 'AbortError'));
    };
    reader.onload = () => { cleanup(); resolve(reader.result); };
    reader.onerror = () => { cleanup(); reject(reader.error); };
    reader.onabort = () => { cleanup(); reject(new DOMException('Export aborted', 'AbortError')); };
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      reader.readAsArrayBuffer(file);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

export async function decodeAudioData(arrayBuffer, AudioContextClass = (window.AudioContext || window.webkitAudioContext)) {
  // The input buffer is consumed only by this decode operation, so avoid
  // making another full-size copy just to protect a value we never reuse.
  const ctx = new AudioContextClass();
  try {
    return await ctx.decodeAudioData(arrayBuffer);
  } finally {
    try { await ctx.close(); } catch (_) {}
  }
}

/**
 * Resolve how an audio clip should play inside the composition.
 * Looping is opt-in (used for background music); narration never loops by default.
 */
export function getAudioClipPlaybackRange(clip, decodedDuration, compositionDuration) {
  const start = Math.max(0, Number(clip?.startTime) || 0);
  const offset = Math.max(0, Number(clip?.trimStart) || 0);
  const clipDuration = Math.max(0, Number(clip?.duration) || 0);
  const timelineRemaining = Math.max(0, Number(compositionDuration) - start);
  if (!Number.isFinite(decodedDuration) || decodedDuration <= offset ||
      clipDuration <= 0 || timelineRemaining <= 0) return null;

  const requestedDuration = Math.min(clipDuration, timelineRemaining);
  const requestedTrimEnd = Number(clip?.trimEnd);
  const sourceEnd = Number.isFinite(requestedTrimEnd) && requestedTrimEnd > offset
    ? Math.min(decodedDuration, requestedTrimEnd)
    : decodedDuration;
  if (sourceEnd <= offset) return null;

  if (clip.loop === true) {
    return { start, offset, duration: requestedDuration, loop: true, loopStart: offset, loopEnd: sourceEnd };
  }

  const availableDuration = Math.max(0, sourceEnd - offset);
  const duration = Math.min(requestedDuration, availableDuration);
  if (duration <= 0.01) return null;
  return { start, offset, duration, loop: false, loopStart: 0, loopEnd: 0 };
}

/**
 * Renders a mixed AudioBuffer for all audio/video clips in the composition.
 */
async function renderMixedAudio(composition, onProgress, abortSignal, maxDecodedAudioBytes) {
  const sampleRate = 48000;
  const duration = composition.duration;
  const channels = 2;
  const length = Math.ceil(duration * sampleRate);

  if (length === 0) return null;

  const audioClips = composition.clips.filter(c => {
    if (c.type !== 'audio' && c.type !== 'video') return false;
    const track = composition.getTrack(c.trackId);
    if (track && (track.muted || !track.visible)) return false;
    // Skip muted camera audio entirely. Decoding it still allocates AudioBuffers
    // even when its gain is zero, wasting memory on mobile exports.
    const hasAudibleEnvelope = (c.keyframes?.volume || []).some(point => Number(point.value) > 0);
    if ((c.volume ?? 1) <= 0 && !hasAudibleEnvelope) return false;
    return Boolean(c.file || c.src);
  });

  if (audioClips.length === 0) return null;

  const offlineCtx = new OfflineAudioContext(channels, length, sampleRate);
  const masterBus = createAudioMasterBus(offlineCtx);

  let decodedCount = 0;
  let decodedAudioBytes = 0;
  const audioNodes = [];
  try {
  for (let i = 0; i < audioClips.length; i++) {
    if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
    const clip = audioClips[i];
    let arrayBuffer = null;
    try {
      if (clip.file) {
        arrayBuffer = await readFileAsArrayBuffer(clip.file, abortSignal);
      } else if (clip.src) {
        const res = await fetch(clip.src, { signal: abortSignal });
        if (!res.ok) {
          throw new Error(`音频资源读取失败（HTTP ${res.status}）。请检查素材文件或重新导入。`);
        }
        arrayBuffer = await res.arrayBuffer();
      }

      if (!arrayBuffer) continue;
      const decoded = await decodeAudioData(arrayBuffer);
      arrayBuffer = null;
      if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
      if (!decoded) continue;

      const playback = getAudioClipPlaybackRange(clip, decoded.duration, duration);
      if (!playback) continue;

      // Decoded source AudioBuffers remain resident until OfflineAudioContext finishes.
      // Count only clips that will actually be connected to the mix.
      const decodedBytes = getDecodedAudioMemoryBytes(decoded);
      decodedAudioBytes = assertDecodedAudioMemoryBudget(decodedAudioBytes, decodedBytes, maxDecodedAudioBytes);

      const source = offlineCtx.createBufferSource();
      source.buffer = decoded;
      if (playback.loop) {
        source.loop = true;
        source.loopStart = playback.loopStart;
        source.loopEnd = playback.loopEnd;
      }

      const gain = offlineCtx.createGain();
      const baseVolume = clip.volume ?? 1;
      const clipStart = playback.start;
      const clipEnd = clipStart + playback.duration;
      const envelope = clip.keyframes?.volume || [];
      const initialVolume = evaluateKeyframes(clip.keyframes, 'volume', clipStart);
      gain.gain.setValueAtTime(initialVolume ?? baseVolume, clipStart);
      for (const point of [...envelope].sort((a, b) => a.time - b.time)) {
        if (point.time > clipStart && point.time < clipEnd) {
          gain.gain.linearRampToValueAtTime(Math.max(0, Number(point.value) || 0), point.time);
        }
      }
      if (envelope.length) {
        const endingVolume = evaluateKeyframes(clip.keyframes, 'volume', clipEnd);
        gain.gain.linearRampToValueAtTime(endingVolume ?? baseVolume, clipEnd);
      }

      source.connect(gain);
      gain.connect(masterBus.node || offlineCtx.destination);
      audioNodes.push({ source, gain });

      source.start(playback.start, playback.offset, playback.duration);

      decodedCount++;
      reportFFmpegProgress(onProgress, Math.round(((i + 1) / audioClips.length) * 100));
    } catch (err) {
      rethrowExportAbort(err);
      const label = clip.name || '未命名音频';
      throw new Error(`音频“${label}”读取或解码失败：${err?.message || '格式不受支持'}。请尝试转换为 MP3 或 WAV 后重新导入。`);
    } finally {
      // Drop the original file bytes even when decoding or cancellation fails.
      arrayBuffer = null;
    }
  }

  if (decodedCount === 0) return null;
  if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');

  const mixed = await offlineCtx.startRendering();
  if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
  return mixed;
  } finally {
    // Also runs when decoding, rendering, or cancellation fails midway.
    releaseRenderedAudioNodes(audioNodes);
    try { masterBus.node?.disconnect?.(); } catch (_) {}
  }
}

/**
 * Converts an AudioBuffer to a standard 16-bit stereo PCM WAV Blob.
 */
export function getAudioWavByteLength(buffer) {
  const channels = Number(buffer?.numberOfChannels);
  const length = Number(buffer?.length);
  if (!Number.isSafeInteger(channels) || channels < 1 || channels > 2 ||
      !Number.isSafeInteger(length) || length <= 0) {
    throw new Error('音频数据尺寸无效，无法安全生成 WAV 文件。');
  }
  const dataBytes = length * channels * 2;
  const totalBytes = 44 + dataBytes;
  if (!Number.isSafeInteger(dataBytes) || !Number.isSafeInteger(totalBytes) ||
      dataBytes > 0xffffffff - 36) {
    throw new Error('音频过长，WAV 文件超过安全尺寸限制，请缩短视频或分段导出。');
  }
  return totalBytes;
}

export async function audioBufferToWav(buffer, abortSignal, chunkFrames = 8192) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1;
  const bitDepth = 16;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteCount = buffer.length * blockAlign;
  const bufferByteCount = getAudioWavByteLength(buffer);

  const arrayBuffer = new ArrayBuffer(bufferByteCount);
  const view = new DataView(arrayBuffer);

  function writeString(offset, string) {
    for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
  }
  function checkAborted() {
    if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
  }

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataByteCount, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, 'data');
  view.setUint32(40, dataByteCount, true);

  const channels = [];
  for (let i = 0; i < numChannels; i++) channels.push(buffer.getChannelData(i));

  let offset = 44;
  for (let start = 0; start < buffer.length; start += chunkFrames) {
    checkAborted();
    const end = Math.min(buffer.length, start + chunkFrames);
    for (let i = start; i < end; i++) {
      for (let c = 0; c < numChannels; c++) {
        let sample = Math.max(-1, Math.min(1, channels[c][i]));
        sample = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        view.setInt16(offset, sample, true);
        offset += 2;
      }
    }
    if (end < buffer.length) {
      // Yield so cancel clicks and worker messages can be processed between chunks.
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  checkAborted();
  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

function seekVideoToOffset(video, offset, abortSignal) {
  return new Promise((resolve, reject) => {
    if (abortSignal?.aborted) {
      reject(new DOMException('Export aborted', 'AbortError'));
      return;
    }
    const safeOffset = Number.isFinite(video.duration)
      ? Math.max(0, Math.min(offset, Math.max(0, video.duration - 0.04)))
      : Math.max(0, offset);
    if (Math.abs(video.currentTime - safeOffset) < 0.01 && video.readyState >= 2) {
      resolve();
      return;
    }
    let handled = false;
    let timer = null;
    let frameCallbackId = null;
    let frameCallbackKind = null;
    let videoFrameFallbackTimer = null;
    const scheduleNextPaint = callback => {
      if (typeof requestAnimationFrame === 'function') {
        return { kind: 'animation', id: requestAnimationFrame(callback) };
      }
      // Older embedded WebViews may not expose requestAnimationFrame.
      return { kind: 'timeout', id: setTimeout(callback, 16) };
    };
    const cleanup = (error = null) => {
      if (handled) return;
      handled = true;
      clearTimeout(timer);
      if (videoFrameFallbackTimer !== null) {
        clearTimeout(videoFrameFallbackTimer);
        videoFrameFallbackTimer = null;
      }
      // Abort may happen after seeked but before the decoded frame/paint callback.
      // Cancel that pending callback too, rather than retaining a stale export closure.
      if (frameCallbackId !== null) {
        try {
          if (frameCallbackKind === 'video' && typeof video.cancelVideoFrameCallback === 'function') {
            video.cancelVideoFrameCallback(frameCallbackId);
          } else if (frameCallbackKind === 'animation') {
            cancelAnimationFrame(frameCallbackId);
          } else if (frameCallbackKind === 'timeout') {
            clearTimeout(frameCallbackId);
          }
        } catch (_) {}
        frameCallbackId = null;
        frameCallbackKind = null;
      }
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadeddata', onDataReady);
      video.removeEventListener('canplay', onDataReady);
      video.removeEventListener('error', onError);
      abortSignal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };
    const onError = () => cleanup(new Error('视频定位失败，请检查视频文件是否损坏或格式是否受支持。'));
    const onAbort = () => cleanup(new DOMException('Export aborted', 'AbortError'));
    const onDataReady = () => {
      // Setting currentTime to its existing value may not emit "seeked".
      // A decoded-data event must therefore also be able to finish the wait.
      if (Math.abs(video.currentTime - safeOffset) <= 0.01 && video.readyState >= 2) {
        onSeeked();
      }
    };
    const onSeeked = () => {
      // loadeddata and canplay may both fire for the same seek. Schedule only
      // one completion callback so duplicate events cannot retain extra closures.
      if (handled || frameCallbackId !== null) return;
      // Wait for a decoded frame where supported, otherwise wait one paint.
      // Some embedded/mobile browsers expose the API but fail to schedule it;
      // fall back to animation-frame instead of leaving the seek until timeout.
      if (typeof video.requestVideoFrameCallback === 'function') {
        try {
          frameCallbackKind = 'video';
          frameCallbackId = video.requestVideoFrameCallback(() => {
            if (videoFrameFallbackTimer !== null) {
              clearTimeout(videoFrameFallbackTimer);
              videoFrameFallbackTimer = null;
            }
            frameCallbackId = null;
            frameCallbackKind = null;
            cleanup();
          });
          // Some embedded browsers expose requestVideoFrameCallback but never
          // invoke it after seeking. Fall back to the next paint quickly rather
          // than forcing a full three-second timeout for every exported frame.
          videoFrameFallbackTimer = setTimeout(() => {
            if (handled || frameCallbackKind !== 'video') return;
            try { video.cancelVideoFrameCallback?.(frameCallbackId); } catch (_) {}
            frameCallbackId = null;
            frameCallbackKind = null;
            try {
              const fallback = scheduleNextPaint(() => {
                frameCallbackId = null;
                frameCallbackKind = null;
                cleanup();
              });
              frameCallbackKind = fallback.kind;
              frameCallbackId = fallback.id;
            } catch (error) {
              cleanup(error);
            }
          }, 250);
          return;
        } catch (_) {
          frameCallbackKind = null;
          frameCallbackId = null;
        }
      }
      try {
        const fallback = scheduleNextPaint(() => {
          frameCallbackId = null;
          frameCallbackKind = null;
          cleanup();
        });
        frameCallbackKind = fallback.kind;
        frameCallbackId = fallback.id;
      } catch (error) {
        cleanup(error);
      }
    };
    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('loadeddata', onDataReady);
    video.addEventListener('canplay', onDataReady);
    video.addEventListener('error', onError, { once: true });
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => cleanup(new Error('等待视频画面定位超时，请尝试更短或更兼容的 MP4 素材。')), 3000);
    try {
      // Avoid assigning the same timestamp while metadata is ready but the
      // first decoded frame is not: some browsers then never emit "seeked".
      if (!(Math.abs(video.currentTime - safeOffset) <= 0.01 && video.readyState < 2)) {
        video.currentTime = safeOffset;
      }
    } catch (error) {
      cleanup(error);
    }
  });
}

/**
 * Validate timeline media references before expensive browser/WASM allocations.
 * Export must fail clearly rather than silently render missing assets as blanks.
 */
export function validateCompositionMedia(composition) {
  if (!composition || !Array.isArray(composition.clips)) {
    throw new Error('项目时间线数据无效，请重新打开项目后重试。');
  }
  // Audio-only or empty timelines otherwise produce a valid-looking black MP4.
  // A text card is a legitimate visual composition, so include text clips here.
  const getClipTrack = clip => typeof composition.getTrack === 'function'
    ? composition.getTrack(clip.trackId)
    : composition.tracks?.find(item => item.id === clip.trackId);
  const isClipExported = clip => {
    const track = getClipTrack(clip);
    if (!track) return true;
    if (track.visible === false) return false;
    if (clip.type === 'audio' && track.muted) return false;
    return true;
  };
  const hasVisibleVisualClip = composition.clips.some(clip =>
    ['video', 'image', 'text'].includes(clip.type) && isClipExported(clip)
  );
  if (!hasVisibleVisualClip) {
    throw new Error('时间线上还没有可见的画面内容，请检查照片、视频或字幕轨道是否被隐藏。');
  }
  const mediaClips = composition.clips.filter(clip =>
    ['video', 'image', 'audio'].includes(clip.type) && isClipExported(clip)
  );
  for (const clip of mediaClips) {
    const label = clip.name || '未命名素材';
    if (!Number.isFinite(clip.startTime) || clip.startTime < 0 ||
        !Number.isFinite(clip.duration) || clip.duration <= 0) {
      throw new Error(`素材“${label}”的时间或时长无效，请删除后重新导入。`);
    }
    if (clip.type === 'video') {
      if (!clip.element || !clip.element.videoWidth || !clip.element.videoHeight) {
        throw new Error(`视频“${label}”尚未准备好或原始文件已丢失，请重新导入该视频后再导出。`);
      }
    } else if (clip.type === 'image') {
      if (!clip.element || !clip.element.naturalWidth || !clip.element.naturalHeight) {
        throw new Error(`图片“${label}”尚未加载或原始文件已丢失，请重新导入该图片后再导出。`);
      }
    } else if (!clip.file && !clip.src) {
      throw new Error(`音频“${label}”缺少原始文件，请重新导入后再导出。`);
    }
  }
  return true;
}

/**
 * High quality offline frame export with audio mixing and FFmpeg MP4 encoding.
 */
async function exportCompositionInternal(composition, canvasPreview, onProgress, abortSignal, options = {}) {
  const duration = composition?.duration;
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('时间线总时长无效或为空，请检查素材时长后重试。');
  }

  if (abortSignal?.aborted) {
    throw new DOMException('Export aborted', 'AbortError');
  }

  function checkAborted() {
    if (abortSignal?.aborted) {
      throw new DOMException('Export aborted', 'AbortError');
    }
  }

  const width = options.width || composition.width || 1920;
  const height = options.height || composition.height || 1080;
  const fps = options.fps || 30;
  const quality = options.quality || 'high';
  const { totalFramesEstimate } = validateExportSettings({ duration, width, height, fps });

  validateCompositionMedia(composition);

  // FFmpeg.wasm keeps imported frames in its virtual filesystem until encoding.
  // Bound the workload on phones before allocating hundreds of large JPEG frames.
  const maxFrames = options.mobileSafe === false ? 1800 : 900;
  const deviceMemory = typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined;
  const maxFrameBytes = options.maxFrameBytes ?? getDefaultExportFrameBudget(deviceMemory, options.mobileSafe !== false);
  if (!Number.isSafeInteger(maxFrameBytes) || maxFrameBytes <= 0) {
    throw new Error('导出帧内存预算无效，请恢复默认导出设置后重试。');
  }
  if (totalFramesEstimate > maxFrames) {
    throw new Error(`手机安全导出最多支持约 ${Math.floor(maxFrames / fps)} 秒（当前设置会生成 ${totalFramesEstimate} 帧）。请缩短视频，或选择较低帧率后重试。`);
  }
  if (width * height > 1920 * 1080) {
    throw new Error('当前导出分辨率过高，手机端建议使用720p左右画幅后重试。');
  }

  reportFFmpegProgress(onProgress, 0, 'Loading FFmpeg');

  if (!ffmpegLoaded || !ffmpeg) {
    await loadFFmpeg(undefined, abortSignal);
  }

  checkAborted();

  const inputFiles = [];
  let totalFrameBytes = 0;
  const exportFFmpeg = ffmpeg;
  let offscreenCanvas = null;

  try {
    reportFFmpegProgress(onProgress, 5, 'Rendering mixed audio');

    // OfflineAudioContext allocates a float32 stereo output before WAV conversion.
    // Reject a risky audio render before that large allocation happens on phones.
    const mayRenderAudio = composition.clips.some(clip => {
      if (clip.type !== 'audio' && clip.type !== 'video') return false;
      const track = composition.getTrack(clip.trackId);
      if (track && (track.muted || !track.visible)) return false;
      const hasAudibleEnvelope = (clip.keyframes?.volume || []).some(point => Number(point.value) > 0);
      if ((clip.volume ?? 1) <= 0 && !hasAudibleEnvelope) return false;
      return Boolean(clip.file || clip.src);
    });
    let decodedAudioMemoryBudget = 0;
    if (mayRenderAudio) {
      const estimatedAudioPeakBytes = getAudioExportPeakMemoryEstimate(duration);
      assertFrameMemoryBudget(0, estimatedAudioPeakBytes, maxFrameBytes);
      // Reserve the full render + WAV handoff peak before retaining decoded
      // source buffers, so later conversion copies cannot exceed this budget.
      decodedAudioMemoryBudget = getDecodedAudioMemoryBudget(maxFrameBytes, estimatedAudioPeakBytes);
    }

    let audioBuffer = null;
    try {
      audioBuffer = await renderMixedAudio(composition, (pct) => {
        reportFFmpegProgress(onProgress, 5 + Math.round(pct * 0.15), 'Rendering mixed audio');
      }, abortSignal, decodedAudioMemoryBudget);
    } catch (audioErr) {
      // Cancellation is a control-flow outcome, not an audio failure.
      rethrowExportAbort(audioErr);
      // Never silently export a silent video when the user added narration or music.
      // Make the audio problem visible so the user can fix it and retry.
      throw new Error(`配乐或配音处理失败，已停止导出，避免生成无声视频。原因：${audioErr?.message || '音频处理异常'}`);
    }

    checkAborted();
    const hasAudio = Boolean(audioBuffer && audioBuffer.length > 0 && audioBuffer.duration > 0.05);
    // Tiny/empty renders are not written to FFmpeg; release their buffer now.
    if (!hasAudio) audioBuffer = null;

    // Encode mixed audio now, then release its large AudioBuffer before the
    // JPEG frame sequence accumulates in FFmpeg's virtual filesystem.
    if (hasAudio) {
      let wavBlob = null;
      let wavData = null;
      try {
        // Reject an oversized WAV before allocating its full ArrayBuffer/Blob.
        const expectedWavBytes = getAudioWavByteLength(audioBuffer);
        assertFrameMemoryBudget(0, expectedWavBytes, maxFrameBytes);
        wavBlob = await audioBufferToWav(audioBuffer, abortSignal);
        wavData = await fetchFile(wavBlob);
        if (wavData.byteLength !== expectedWavBytes) {
          throw new Error('音频转换结果尺寸异常，已停止导出以保护手机内存。');
        }
        totalFrameBytes = assertFrameMemoryBudget(totalFrameBytes, wavData.byteLength, maxFrameBytes);
        trackExportFile(inputFiles, 'audio.wav');
        await exportFFmpeg.writeFile('audio.wav', wavData);
      } finally {
        // Release every large JS-side audio representation on success, error,
        // or cancellation before video frames begin accumulating.
        wavData = null;
        wavBlob = null;
        audioBuffer = null;
      }
    }

    reportFFmpegProgress(onProgress, 20, 'Rendering video frames');

    offscreenCanvas = document.createElement('canvas');
    offscreenCanvas.width = width;
    offscreenCanvas.height = height;
    const offCtx = offscreenCanvas.getContext('2d');
    if (!offCtx) {
      offscreenCanvas.width = 0;
      offscreenCanvas.height = 0;
      offscreenCanvas = null;
      throw new Error('手机浏览器无法创建视频渲染画布。请关闭其他占用内存的页面后重试，或降低导出分辨率。');
    }

    const totalFrames = Math.ceil(duration * fps);
    const frameDuration = 1 / fps;
    const videoClips = getExportableVideoClips(composition);

    const jpegQuality = quality === 'low' ? 0.68 : quality === 'medium' ? 0.78 : 0.88;
    for (let f = 0; f < totalFrames; f++) {
      checkAborted();
      const time = f * frameDuration;

      const seekTasks = [];
      for (const vClip of videoClips) {
        if (time >= vClip.startTime && time < vClip.startTime + vClip.duration) {
          const offset = time - vClip.startTime + vClip.trimStart;
          seekTasks.push(signal => seekVideoToOffset(vClip.element, offset, signal));
        }
      }
      await runAbortableVideoSeekBatch(seekTasks, abortSignal);

      canvasPreview.renderOffline(offCtx, time, width, height);

      let frameBlob = null;
      let frameBuffer = null;
      try {
        frameBlob = await captureCanvasBlob(offscreenCanvas, 'image/jpeg', jpegQuality, abortSignal);
        checkAborted();

        if (!frameBlob) {
          throw new Error(`Failed to capture canvas frame ${f}`);
        }

        const frameBytes = frameBlob.size;
        // During fetchFile, the Blob and returned Uint8Array coexist. During
        // writeFile, the Uint8Array and FFmpeg WASM filesystem copy coexist.
        // Reserve both copies against previously retained audio/video inputs.
        assertFrameMemoryBudget(totalFrameBytes, frameBytes * 2, maxFrameBytes);
        const frameName = `frame_${String(f).padStart(5, '0')}.jpg`;
        frameBuffer = await fetchFile(frameBlob);
        // Release the Blob before FFmpeg allocates its virtual-filesystem copy.
        frameBlob = null;
        trackExportFile(inputFiles, frameName);
        await exportFFmpeg.writeFile(frameName, frameBuffer);
        // Only the retained FFmpeg filesystem copy remains after the write.
        totalFrameBytes = assertFrameMemoryBudget(totalFrameBytes, frameBytes, maxFrameBytes);
      } finally {
        // Drop JS references immediately, including on write/abort failures.
        frameBlob = null;
        frameBuffer = null;
      }

      const progressPct = 20 + Math.round((f / totalFrames) * 60);
      reportFFmpegProgress(onProgress, progressPct, 'Rendering video frames');
    }

    reportFFmpegProgress(onProgress, 82, 'Encoding video');

    const logMessages = [];
    const logCb = ({ message }) => {
      appendBoundedExportLog(logMessages, message);
      console.log('[ffmpeg]', message);
    };
    exportFFmpeg.on('log', logCb);

    const args = [
      '-framerate', String(fps),
      '-start_number', '0',
      '-i', 'frame_%05d.jpg',
    ];

    if (hasAudio) {
      args.push('-i', 'audio.wav');
    }

    args.push(
      '-vf', `pad=ceil(iw/2)*2:ceil(ih/2)*2`,
      '-c:v', 'libx264',
      '-preset', quality === 'low' ? 'superfast' : 'ultrafast',
      '-crf', quality === 'high' ? '23' : quality === 'medium' ? '26' : '29',
      '-pix_fmt', 'yuv420p'
    );

    if (hasAudio) {
      args.push('-c:a', 'aac', '-b:a', quality === 'low' ? '96k' : '128k');
    } else {
      args.push('-an');
    }

    // Preserve the complete composition even when a source audio file is shorter.
    args.push('-t', duration.toFixed(3));
    args.push('export.mp4');

    trackExportFile(inputFiles, 'export.mp4');
    let ret;
    const encoder = exportFFmpeg;
    const terminateEncoder = () => {
      // FFmpeg.wasm cannot interrupt an active exec command through AbortSignal.
      // Use the same identity-guarded retirement path as runtime failures so a
      // late cancellation can never clear a newer worker instance.
      invalidateFFmpegInstance(encoder, () => ffmpeg === encoder, () => {
        ffmpeg = null;
        ffmpegLoaded = false;
      });
    };
    if (abortSignal) abortSignal.addEventListener('abort', terminateEncoder, { once: true });
    try {
      checkAborted();
      try {
        ret = await encoder.exec(args);
        checkAborted();
      } catch (error) {
        // A rejected worker command can leave the WASM instance unusable.
        // Retire only this instance; never clear a newer replacement worker.
        if (error?.name !== 'AbortError' && !abortSignal?.aborted) {
          invalidateFFmpegInstance(encoder, () => ffmpeg === encoder, () => {
            ffmpeg = null;
            ffmpegLoaded = false;
          });
        }
        throw error;
      }
    } finally {
      if (abortSignal) abortSignal.removeEventListener('abort', terminateEncoder);
      try { encoder.off('log', logCb); } catch (_) {}
    }

    if (ret !== 0) {
      const errDetail = logMessages.slice(-15).join('\n');
      throw new Error(`FFmpeg encoding failed (exit code ${ret}):\n${errDetail}`);
    }

    reportFFmpegProgress(onProgress, 95, 'Finalizing export');

    // Keep cancellation active while the encoded MP4 is copied out of the
    // FFmpeg virtual filesystem. A large file read can take noticeable time
    // on mobile even after encoding has completed.
    checkAborted();
    if (abortSignal) abortSignal.addEventListener('abort', terminateEncoder, { once: true });
    let mp4Data;
    try {
      try {
        mp4Data = await encoder.readFile('export.mp4');
        checkAborted();
      } catch (error) {
        if (error?.name !== 'AbortError' && !abortSignal?.aborted) {
          invalidateFFmpegInstance(encoder, () => ffmpeg === encoder, () => {
            ffmpeg = null;
            ffmpegLoaded = false;
          });
        }
        throw error;
      }
    } finally {
      if (abortSignal) abortSignal.removeEventListener('abort', terminateEncoder);
    }

    if (!mp4Data || mp4Data.length === 0) {
      throw new Error('FFmpeg failed to produce output MP4');
    }
    validateMp4Output(mp4Data);
    // During handoff, the encoded MP4 remains in WASM memory while readFile
    // returns JS bytes and Blob construction copies those bytes again.
    assertMp4OutputPeakMemoryBudget(totalFrameBytes, mp4Data.byteLength, maxFrameBytes);

    reportFFmpegProgress(onProgress, 100, 'Export complete');
    const outputBlob = createMp4Blob(mp4Data);
    // Blob owns the finished output; drop the JS readback view before cleanup.
    mp4Data = null;
    return { blob: outputBlob, ext: 'mp4' };
  } finally {
    try {
      await cleanupFiles(inputFiles, exportFFmpeg);
    } finally {
      // Canvas backing stores can be large on mobile. Release them even if
      // virtual-filesystem cleanup unexpectedly fails.
      if (offscreenCanvas) {
        try { offscreenCanvas.width = 0; } catch (_) {}
        try { offscreenCanvas.height = 0; } catch (_) {}
        offscreenCanvas = null;
      }
    }
  }
}


/**
 * FFmpeg's virtual filesystem and worker are shared resources. Keep the entire
 * export lifecycle (including load, render, exec, readback and cleanup) serial.
 * A caller cancelled while queued exits without touching the active export.
 */
export function exportComposition(composition, canvasPreview, onProgress, abortSignal, options = {}) {
  return enqueueFFmpegExport(
    () => exportCompositionInternal(composition, canvasPreview, onProgress, abortSignal, options),
    abortSignal
  );
}

/** Create the output Blob directly from FFmpeg's byte view without an extra full-size slice copy. */
export function createMp4Blob(data) {
  if (!data || data.length === 0) throw new Error('FFmpeg failed to produce output MP4');
  return new Blob([data], { type: 'video/mp4' });
}

// Keep the public export surface stable for the application orchestrator.
