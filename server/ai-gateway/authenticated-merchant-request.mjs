import { verifyMerchantSessionWithStore } from './session-lifecycle.mjs';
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
  sessionStore,
  quotaStore,
  requestId,
  dayKey,
  model,
  maxTokens,
  limits,
  callProvider,
  getActualTokens,
  isDefinitelyNonBillableError
} = {}) {
  const session = await verifyMerchantSessionWithStore({
    cookieHeader,
    csrfToken,
    sessionStore,
    sessionOptions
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
    getActualTokens,
    isDefinitelyNonBillableError
  });
  const reason = result.reason || '';
  let statusCode = 200;
  if (!result.success) {
    if (reason === 'quota_store_unavailable' || reason === 'atomic_quota_store_required' ||
        reason.includes('pending_reconciliation') || reason.includes('release_failed')) statusCode = 503;
    else if (reason.startsWith('upstream_failed') || reason === 'upstream_rejected_non_billable') statusCode = 502;
    else if (reason.startsWith('daily_') || reason === 'request_token_limit_exceeded') statusCode = 429;
    else statusCode = 400;
  }
  return { ...result, statusCode, principalId: session.principalId };
}
