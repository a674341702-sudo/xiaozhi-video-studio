import { randomUUID } from 'node:crypto';
import { runAuthenticatedMerchantAiRequest } from './authenticated-merchant-request.mjs';
import { readMerchantAuthJsonBody, isMerchantAuthRequestSameOrigin } from './merchant-auth-http-adapter.mjs';
import { createChatPayload } from './server.mjs';

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Pragma': 'no-cache', 'X-Content-Type-Options': 'nosniff' },
  body
});

/**
 * Framework-neutral authenticated merchant AI boundary.
 * All identity, quota, time-zone, and provider dependencies are server supplied.
 * The request body can never select a merchant principal or quota policy.
 */
export async function handleMerchantAiHttpRequest(request, dependencies = {}) {
  const {
    allowedOrigin, sessionOptions, sessionStore, quotaStore, limits,
    getDayKey, callProvider, getActualTokens, isDefinitelyNonBillableError
  } = dependencies;
  if (!isMerchantAuthRequestSameOrigin(request, allowedOrigin)) return json(403, { success: false, error: 'cross_origin_request_rejected' });
  if (request?.method !== 'POST' || request?.url !== '/api/merchant/ai/chat') return json(404, { success: false, error: 'not_found' });
  if (!sessionOptions || !sessionStore || !quotaStore || !limits ||
      typeof getDayKey !== 'function' || typeof callProvider !== 'function' ||
      typeof getActualTokens !== 'function') {
    return json(503, { success: false, error: 'merchant_ai_unavailable' });
  }
  const csrfToken = request?.headers?.['x-csrf-token'];
  if (typeof csrfToken !== 'string' || csrfToken.length < 32 || csrfToken.length > 256) {
    return json(401, { success: false, error: 'csrf_token_invalid' });
  }
  const parsed = await readMerchantAuthJsonBody(request, { maxBytes: 64 * 1024 });
  if (!parsed.success) return json(parsed.statusCode, { success: false, error: parsed.error });
  const { messages, model = 'qwen3.7-plus', maxTokens = 1000 } = parsed.body;
  let payload;
  try {
    payload = createChatPayload({ messages, model, maxTokens });
  } catch {
    return json(400, { success: false, error: 'invalid_ai_request' });
  }
  let dayKey;
  try { dayKey = await getDayKey(); } catch { return json(503, { success: false, error: 'merchant_ai_unavailable' }); }
  if (typeof dayKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) {
    return json(503, { success: false, error: 'merchant_ai_unavailable' });
  }
  let result;
  try {
    result = await runAuthenticatedMerchantAiRequest({
      cookieHeader: request?.headers?.cookie,
      csrfToken,
      sessionOptions,
      sessionStore,
      quotaStore,
      requestId: randomUUID(),
      dayKey,
      model: payload.model,
      maxTokens: payload.max_tokens,
      limits,
      callProvider: () => callProvider(payload),
      getActualTokens,
      isDefinitelyNonBillableError
    });
  } catch {
    // Never expose dependency/provider exception details or imply a reservation
    // was safely released when the outcome may be unknown.
    return json(503, { success: false, error: 'merchant_ai_temporarily_unavailable' });
  }
  if (!result.success) return json(result.statusCode || 503, { success: false, error: result.reason || 'merchant_ai_request_failed' });
  return json(200, {
    success: true,
    content: result.result?.content,
    model: result.result?.model || payload.model,
    usage: result.usage
  });
}
