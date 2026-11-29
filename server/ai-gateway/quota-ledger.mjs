import { randomUUID } from 'node:crypto';
import { DEFAULT_AI_QUOTA_LIMITS } from './quota-policy.mjs';

function validPrincipal(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 160;
}

function validRequestId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(value);
}

function validDayKey(value) {
  return typeof value === 'string' && /^\\d{4}-\\d{2}-\\d{2}$/.test(value);
}

/**
 * Persistence adapter contract:
 * - reserveAtomic(input): atomically enforce per-principal/day request and token
 *   limits, deduplicate requestId, and persist a pending reservation.
 * - settleAtomic(input): atomically finalize a pending reservation exactly once.
 * - releaseAtomic(input): atomically release a pending reservation exactly once.
 *
 * The adapter must use a transactional/atomic database implementation. This
 * module intentionally ships no in-memory or pretend-persistent implementation.
 */
export async function reserveAiQuota({
  store,
  principalId,
  model,
  maxTokens,
  dayKey,
  limits = DEFAULT_AI_QUOTA_LIMITS,
  requestId = randomUUID()
} = {}) {
  if (!validPrincipal(principalId)) return { allowed: false, reason: 'verified_principal_required' };
  if (!validRequestId(requestId)) return { allowed: false, reason: 'invalid_request_id' };
  if (!validDayKey(dayKey)) return { allowed: false, reason: 'trusted_day_key_required' };
  if (!store || typeof store.reserveAtomic !== 'function') return { allowed: false, reason: 'atomic_quota_store_required' };
  if (!limits || !Array.isArray(limits.allowedModels) || !limits.allowedModels.includes(model)) return { allowed: false, reason: 'model_not_allowed' };
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > limits.maxTokensPerRequest) return { allowed: false, reason: 'request_token_limit_exceeded' };
  try {
    const result = await store.reserveAtomic({ principalId: principalId.trim(), requestId, dayKey, model, maxTokens, limits });
    if (!result || result.allowed !== true || result.requestId !== requestId || typeof result.reservationId !== 'string' || !result.reservationId) {
      return { allowed: false, reason: result?.reason || 'quota_reservation_rejected' };
    }
    return { allowed: true, requestId, reservationId: result.reservationId, principalId: principalId.trim(), dayKey, reservedTokens: maxTokens };
  } catch {
    return { allowed: false, reason: 'quota_store_unavailable' };
  }
}

export async function settleAiQuota({ store, reservationId, actualTokens } = {}) {
  if (!store || typeof store.settleAtomic !== 'function') return { settled: false, reason: 'atomic_quota_store_required' };
  if (typeof reservationId !== 'string' || !reservationId || !Number.isInteger(actualTokens) || actualTokens < 0) {
    return { settled: false, reason: 'invalid_settlement' };
  }
  try {
    const result = await store.settleAtomic({ reservationId, actualTokens });
    return result?.settled === true ? { settled: true, reservationId, actualTokens } : { settled: false, reason: result?.reason || 'reservation_not_pending' };
  } catch {
    return { settled: false, reason: 'quota_store_unavailable' };
  }
}

export async function releaseAiQuota({ store, reservationId, reason = 'upstream_failed' } = {}) {
  if (!store || typeof store.releaseAtomic !== 'function') return { released: false, reason: 'atomic_quota_store_required' };
  if (typeof reservationId !== 'string' || !reservationId || typeof reason !== 'string' || reason.length > 120) {
    return { released: false, reason: 'invalid_release' };
  }
  try {
    const result = await store.releaseAtomic({ reservationId, reason });
    return result?.released === true ? { released: true, reservationId } : { released: false, reason: result?.reason || 'reservation_not_pending' };
  } catch {
    return { released: false, reason: 'quota_store_unavailable' };
  }
}
