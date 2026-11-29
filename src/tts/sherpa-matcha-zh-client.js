/**
 * Thin client for the pinned sherpa-onnx classic TTS worker.
 *
 * The upstream worker protocol has no request IDs, so this client deliberately
 * permits one generation at a time. It resolves only after modelType=2 is
 * ready and converts returned Float32 samples into the existing WAV File path.
 */
import { createTtsVoiceFile } from './wav-audio.js';

const DEFAULT_READY_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_GENERATION_TIMEOUT_MS = 3 * 60 * 1000;

export function createSherpaMatchaZhClient({
  workerUrl,
  WorkerClass = globalThis.Worker,
  onProgress = () => {},
  readyTimeoutMs = DEFAULT_READY_TIMEOUT_MS,
  generationTimeoutMs = DEFAULT_GENERATION_TIMEOUT_MS,
  now = () => Date.now(),
} = {}) {
  if (!workerUrl) throw new TypeError('A same-origin sherpa-onnx worker URL is required.');
  if (typeof WorkerClass !== 'function') throw new Error('This browser does not support Web Workers.');

  const worker = new WorkerClass(workerUrl);
  let disposed = false;
  let pendingGeneration = null;
  let readyTimer = null;
  let readyResolve;
  let readyReject;
  let readySettled = false;

  const ready = new Promise((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });

  const clearReadyTimer = () => {
    if (readyTimer !== null) clearTimeout(readyTimer);
    readyTimer = null;
  };

  const failPending = (error) => {
    if (!pendingGeneration) return;
    clearTimeout(pendingGeneration.timer);
    const reject = pendingGeneration.reject;
    pendingGeneration = null;
    reject(error);
  };

  const failClient = (error) => {
    if (disposed) return;
    clearReadyTimer();
    readyReject(error);
    failPending(error);
    dispose();
  };

  const handleMessage = (event) => {
    const data = event?.data || {};
    if (disposed) return;

    if (data.type === 'sherpa-onnx-tts-progress') {
      try { onProgress({ stage: 'loading', message: String(data.status || '') }); } catch {}
      return;
    }
    if (data.type === 'sherpa-onnx-tts-generation-progress') {
      try {
        onProgress({
          stage: 'generating',
          progress: Number.isFinite(data.progress) ? Math.max(0, Math.min(1, data.progress)) : null,
        });
      } catch {}
      return;
    }
    if (data.type === 'error') {
      const error = new Error(String(data.message || 'Chinese TTS worker failed.'));
      if (pendingGeneration) failPending(error);
      else failClient(error);
      return;
    }
    if (data.type === 'sherpa-onnx-tts-ready') {
      if (data.modelType !== 2) {
        failClient(new Error('The worker is not configured for the Chinese Matcha model (modelType=2).'));
        return;
      }
      clearReadyTimer();
      readySettled = true;
      readyResolve({
        modelType: data.modelType,
        sampleRate: Number.isInteger(data.sampleRate) ? data.sampleRate : null,
        numSpeakers: Number.isInteger(data.numSpeakers) ? data.numSpeakers : null,
        lang: typeof data.lang === 'string' ? data.lang : '',
      });
      try { onProgress({ stage: 'ready' }); } catch {}
      return;
    }
    if (data.type === 'sherpa-onnx-tts-result') {
      if (!pendingGeneration) return;
      const samples = data.samples instanceof Float32Array
        ? data.samples
        : (data.samples instanceof ArrayBuffer ? new Float32Array(data.samples) : null);
      const sampleRate = Number(data.sampleRate);
      if (!samples?.length || !Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 96000) {
        failPending(new Error('Chinese TTS returned invalid audio samples or sample rate.'));
        return;
      }
      const pending = pendingGeneration;
      clearTimeout(pending.timer);
      pendingGeneration = null;
      try {
        pending.resolve(createTtsVoiceFile(samples, sampleRate, now()));
      } catch (error) {
        pending.reject(error);
      }
    }
  };

  worker.addEventListener('message', handleMessage);
  worker.addEventListener('error', (event) => {
    failClient(new Error(event?.message || 'Chinese TTS worker crashed.'));
  });
  worker.addEventListener('messageerror', () => {
    failClient(new Error('Chinese TTS worker returned an unreadable message.'));
  });

  readyTimer = setTimeout(() => {
    failClient(new Error('Chinese TTS model initialization timed out.'));
  }, readyTimeoutMs);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearReadyTimer();
    if (!readySettled) {
      readySettled = true;
      readyReject(new Error('Chinese TTS client was closed before initialization.'));
    }
    if (pendingGeneration) {
      clearTimeout(pendingGeneration.timer);
      const reject = pendingGeneration.reject;
      pendingGeneration = null;
      reject(new Error('Chinese TTS client was closed.'));
    }
    worker.removeEventListener('message', handleMessage);
    worker.terminate();
  };

  return {
    ready,
    async generate(text, { sid = 0, speed = 1, timeoutMs = generationTimeoutMs } = {}) {
      if (disposed) throw new Error('Chinese TTS client is closed.');
      if (typeof text !== 'string' || !text.trim()) throw new TypeError('Please enter Chinese narration text.');
      if (!Number.isInteger(sid) || sid < 0) throw new RangeError('Speaker ID must be a non-negative integer.');
      if (!Number.isFinite(speed) || speed <= 0 || speed > 3) throw new RangeError('Speech speed must be between 0 and 3.');
      await ready;
      if (disposed) throw new Error('Chinese TTS client is closed.');
      if (pendingGeneration) throw new Error('A Chinese TTS generation is already running.');
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          failPending(new Error('Chinese TTS generation timed out.'));
          dispose();
        }, timeoutMs);
        pendingGeneration = { resolve, reject, timer };
        try {
          worker.postMessage({ type: 'generate', text: text.trim(), sid, speed });
        } catch (error) {
          clearTimeout(timer);
          pendingGeneration = null;
          reject(error);
        }
      });
    },
    dispose,
  };
}
