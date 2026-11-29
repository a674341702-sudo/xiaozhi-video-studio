import { verifyMerchantSession } from './session-auth.mjs';
import { runQuotaProtectedAiRequest } from './quota-protected-request.mjs';

/**
 * Server-side composition boundary for merchant AI calls.
 * principalId is taken exclusively from the signed session, never from input.
 * dayKey must be computed by trusted server code in the configured business timezone.
 */
export async function runAuthenticatedMerchantAiRequest({
  cookieHeader,
  csrfToken,
  sessionOptions,
  quotaStore,
  requestId,
  dayKey,
  model,
  maxTokens,
  limits,
  callProvider,
  getActualTokens
} = {}) {
  const session = verifyMerchantSession({
    cookieHeader,
    csrfToken,
    ...(sessionOptions || {})
  });
  if (!session.authenticated) {
    return { success: false, statusCode: 401, reason: session.reason };
  }

  const result = await runQuotaProtectedAiRequest({
    store: quotaStore,
    principalId: session.principalId,
    requestId,
    dayKey,
    model,
    maxTokens,
    limits,
    callProvider,
    getActualTokens
  });
  return {
    ...result,
    statusCode: result.success ? 200 : result.reason === 'verified_principal_required' ? 401 : 429,
    principalId: session.principalId
  };
}
