import { getTrustedPeerIp } from './trusted-peer-ip.mjs';
import { handleMerchantLogin, handleMerchantLogout } from './merchant-auth-handlers.mjs';

const DEFAULT_MAX_BODY_BYTES = 8 * 1024;

/** Read a small JSON request body without trusting Content-Length as the only size guard. */
export async function readMerchantAuthJsonBody(request, { maxBytes = DEFAULT_MAX_BODY_BYTES } = {}) {
  const fail = (statusCode, error) => ({ success: false, statusCode, error });
  if (!request || typeof request[Symbol.asyncIterator] !== 'function' ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 64 * 1024) {
    return fail(400, 'invalid_request');
  }
  const contentType = String(request.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') return fail(415, 'unsupported_content_type');
  const rawLength = request.headers?.['content-length'];
  if (rawLength !== undefined) {
    if (!/^\d+$/.test(String(rawLength))) return fail(400, 'invalid_content_length');
    if (Number(rawLength) > maxBytes) {
      // Consume the rejected body so a keep-alive connection cannot retain unread bytes.
      // The transport layer must still enforce request/header timeouts and connection limits.
      if (typeof request.resume === 'function') request.resume();
      return fail(413, 'request_body_too_large');
    }
  }
  const chunks = [];
  let bytes = 0;
  let tooLarge = false;
  try {
    for await (const chunk of request) {
      if (tooLarge) continue;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > maxBytes) {
        // Keep consuming without buffering so the request iterator can finish cleanly.
        tooLarge = true;
        chunks.length = 0;
        continue;
      }
      chunks.push(buffer);
    }
  } catch {
    return fail(400, 'request_body_unreadable');
  }
  if (tooLarge) return fail(413, 'request_body_too_large');
  let decoded;
  try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)); }
  catch { return fail(400, 'invalid_utf8'); }
  let value;
  try { value = JSON.parse(decoded || '{}'); }
  catch { return fail(400, 'invalid_json'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(400, 'json_object_required');
  return { success: true, body: value };
}

/** Require an exact configured origin and reject browser cross-site Fetch Metadata. */
export function isMerchantAuthRequestSameOrigin(request, allowedOrigin) {
  if (typeof allowedOrigin !== 'string' || !allowedOrigin.trim()) return false;
  let expected;
  try {
    const parsed = new URL(allowedOrigin);
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.origin !== allowedOrigin) return false;
    expected = parsed.origin;
  } catch {
    return false;
  }
  const origin = request?.headers?.origin;
  if (typeof origin !== 'string') return false;
  let actual;
  try { actual = new URL(origin).origin; } catch { return false; }
  if (actual !== expected || origin !== actual) return false;
  const fetchSite = request?.headers?.['sec-fetch-site'];
  if (fetchSite !== undefined && fetchSite !== 'same-origin') return false;
  return true;
}

const errorResponse = (statusCode, error) => ({
  statusCode,
  headers: { 'Cache-Control': 'no-store', 'Pragma': 'no-cache', 'Content-Type': 'application/json; charset=utf-8' },
  body: { success: false, error }
});

/**
 * Framework-neutral HTTP adapter. The caller remains responsible for writing
 * status/headers/body to the socket; this function never registers a public route.
 */
export async function handleMerchantAuthHttpRequest(request, dependencies = {}) {
  if (!isMerchantAuthRequestSameOrigin(request, dependencies.allowedOrigin)) {
    return errorResponse(403, 'cross_origin_request_rejected');
  }
  const method = request?.method;
  const path = request?.url;
  const knownPaths = new Set(['/api/merchant/login', '/api/merchant/logout']);
  if (knownPaths.has(path) && method !== 'POST') {
    return {
      ...errorResponse(405, 'method_not_allowed'),
      headers: { ...errorResponse(405, 'method_not_allowed').headers, Allow: 'POST' }
    };
  }
  if (method === 'POST' && path === '/api/merchant/login') {
    const parsed = await readMerchantAuthJsonBody(request);
    if (!parsed.success) return errorResponse(parsed.statusCode, parsed.error);
    const clientIp = getTrustedPeerIp(request);
    if (!clientIp) return errorResponse(503, 'trusted_client_ip_unavailable');
    try {
      return await handleMerchantLogin({ ...dependencies, body: parsed.body, clientIp });
    } catch {
      return errorResponse(503, 'merchant_login_unavailable');
    }
  }
  if (method === 'POST' && path === '/api/merchant/logout') {
    const csrfToken = request?.headers?.['x-csrf-token'];
    if (typeof csrfToken !== 'string' || csrfToken.length < 32 || csrfToken.length > 256) {
      return errorResponse(401, 'csrf_token_invalid');
    }
    try {
      return await handleMerchantLogout({
        ...dependencies,
        cookieHeader: request?.headers?.cookie,
        csrfToken
      });
    } catch {
      return errorResponse(503, 'merchant_logout_unavailable');
    }
  }
  return errorResponse(404, 'not_found');
}
