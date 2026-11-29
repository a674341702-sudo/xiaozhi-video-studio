/**
 * Create a Blob URL, trigger a browser download, and keep the URL alive long
 * enough for mobile browsers to hand the file to their download manager.
 */
export function downloadBlob(blob, filename, {
  urlApi = URL,
  documentRef = document,
  setTimeoutFn = setTimeout
} = {}) {
  const url = urlApi.createObjectURL(blob);
  let anchor = null;

  try {
    // Keep element creation inside the guarded section: embedded browsers can
    // throw here too, after the Blob URL has already been allocated.
    anchor = documentRef.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    documentRef.body.appendChild(anchor);
    anchor.click();
  } catch (error) {
    try { anchor?.remove(); } catch (_) {}
    try { urlApi.revokeObjectURL(url); } catch (_) {}
    throw error;
  }

  try { anchor.remove(); } catch (_) {}
  try {
    setTimeoutFn(() => {
      try { urlApi.revokeObjectURL(url); } catch (_) {}
    }, 5 * 60 * 1000);
  } catch (error) {
    // Do not strand a Blob URL forever if the browser cannot schedule expiry.
    try { urlApi.revokeObjectURL(url); } catch (_) {}
    throw error;
  }
  return url;
}
