/**
 * Load the FFmpeg core while keeping its temporary WASM object URL alive only
 * for the duration of instance.load(). The core worker fetches/instantiates the
 * WASM during load; retaining the blob URL afterward leaks a browser resource.
 */
export async function loadFFmpegCoreWithTemporaryWasmUrl({
  instance,
  coreURL,
  createWasmUrl,
  revokeObjectURL = url => URL.revokeObjectURL(url),
}) {
  let wasmURL = null;
  try {
    wasmURL = await createWasmUrl();
    await instance.load({ coreURL, wasmURL });
    return true;
  } finally {
    if (wasmURL) {
      try { revokeObjectURL(wasmURL); } catch (_) {
        // URL cleanup must not mask the original FFmpeg load result.
      }
    }
  }
}
