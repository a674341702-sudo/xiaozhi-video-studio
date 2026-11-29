import { reserveAiQuota, settleAiQuota, releaseAiQuota } from './quota-ledger.mjs';

/**
 * Execute one provider request under an atomic quota reservation.
 * Unknown provider outcomes remain pending: a timeout/network failure does not
 * prove the provider did not accept or bill the request.
 */
export async function runQuotaProtectedAiRequest({
  store, principalId, requestId, dayKey, model, maxTokens, limits,
  callProvider, getActualTokens, isDefinitelyNonBillableError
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
  } catch (error) {
    let definitelyNonBillable = false;
    if (typeof isDefinitelyNonBillableError === 'function') {
      try { definitelyNonBillable = isDefinitelyNonBillableError(error) === true; }
      catch { definitelyNonBillable = false; }
    }
    if (!definitelyNonBillable) {
      return {
        success: false,
        reason: 'provider_outcome_unknown_pending_reconciliation',
        reservationId: reservation.reservationId
      };
    }
    const released = await releaseAiQuota({
      store, reservationId: reservation.reservationId, reason: 'confirmed_non_billable_rejection'
    });
    return released.released
      ? { success: false, reason: 'upstream_rejected_non_billable', reservationId: reservation.reservationId }
      : { success: false, reason: 'upstream_rejected_quota_release_failed', reservationId: reservation.reservationId };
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
