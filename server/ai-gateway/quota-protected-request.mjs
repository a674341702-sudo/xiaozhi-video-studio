import { reserveAiQuota, settleAiQuota, releaseAiQuota } from './quota-ledger.mjs';

/**
 * Execute one provider request under an atomic quota reservation.
 * A settlement failure deliberately leaves the reservation pending for
 * reconciliation; it must never release quota after a possibly billable call.
 */
export async function runQuotaProtectedAiRequest({
  store, principalId, requestId, dayKey, model, maxTokens, limits,
  callProvider, getActualTokens
} = {}) {
  if (typeof callProvider !== 'function' || typeof getActualTokens !== 'function') {
    return { success: false, reason: 'provider_and_usage_handlers_required' };
  }

  const reservation = await reserveAiQuota({
    store, principalId, requestId, dayKey, model, maxTokens, limits
  });
  if (!reservation.allowed) return { success: false, reason: reservation.reason };

  let providerResult;
  try {
    providerResult = await callProvider();
  } catch {
    const released = await releaseAiQuota({
      store, reservationId: reservation.reservationId, reason: 'upstream_failed'
    });
    return released.released
      ? { success: false, reason: 'upstream_failed', reservationId: reservation.reservationId }
      : { success: false, reason: 'upstream_failed_quota_release_failed', reservationId: reservation.reservationId };
  }

  let actualTokens;
  try {
    actualTokens = getActualTokens(providerResult);
  } catch {
    return { success: false, reason: 'usage_unavailable_pending_reconciliation', reservationId: reservation.reservationId };
  }
  const settled = await settleAiQuota({
    store, reservationId: reservation.reservationId, actualTokens
  });
  if (!settled.settled) {
    return { success: false, reason: 'quota_settlement_failed_pending_reconciliation', reservationId: reservation.reservationId };
  }
  return { success: true, result: providerResult, usage: { actualTokens }, reservationId: reservation.reservationId };
}
