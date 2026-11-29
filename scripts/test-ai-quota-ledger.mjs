import assert from 'node:assert/strict';
import { reserveAiQuota, settleAiQuota, releaseAiQuota } from '../server/ai-gateway/quota-ledger.mjs';

function createAtomicTestStore() {
  const reservations = new Map();
  const usage = new Map();
  return {
    reservations,
    usage,
    async reserveAtomic(input) {
      const key = input.requestId;
      if (reservations.has(key)) {
        const existing = reservations.get(key);
        return existing.status === 'pending'
          ? { allowed: true, requestId: key, reservationId: existing.reservationId }
          : { allowed: false, reason: 'request_already_finalized' };
      }
      const bucketKey = input.principalId + ':' + input.dayKey;
      const current = usage.get(bucketKey) || { requests: 0, tokens: 0, pending: 0 };
      if (current.requests >= input.limits.dailyRequests) return { allowed: false, reason: 'daily_request_quota_exceeded' };
      if (current.tokens + current.pending + input.maxTokens > input.limits.dailyTokens) return { allowed: false, reason: 'daily_token_quota_exceeded' };
      const reservationId = 'res_' + key;
      // Mutation occurs before returning: this models the critical atomic section.
      usage.set(bucketKey, { ...current, requests: current.requests + 1, pending: current.pending + input.maxTokens });
      reservations.set(key, { reservationId, bucketKey, reserved: input.maxTokens, status: 'pending' });
      return { allowed: true, requestId: key, reservationId };
    },
    async settleAtomic({ reservationId, actualTokens }) {
      const record = [...reservations.values()].find((item) => item.reservationId === reservationId);
      if (!record || record.status !== 'pending' || actualTokens > record.reserved) return { settled: false, reason: 'reservation_not_pending_or_invalid_usage' };
      const current = usage.get(record.bucketKey);
      usage.set(record.bucketKey, { ...current, pending: current.pending - record.reserved, tokens: current.tokens + actualTokens });
      record.status = 'settled';
      return { settled: true };
    },
    async releaseAtomic({ reservationId }) {
      const record = [...reservations.values()].find((item) => item.reservationId === reservationId);
      if (!record || record.status !== 'pending') return { released: false, reason: 'reservation_not_pending' };
      const current = usage.get(record.bucketKey);
      usage.set(record.bucketKey, { ...current, pending: current.pending - record.reserved, requests: current.requests - 1 });
      record.status = 'released';
      return { released: true };
    }
  };
}

const limits = { dailyRequests: 2, dailyTokens: 1200, maxTokensPerRequest: 1000, allowedModels: ['qwen-plus'] };
const store = createAtomicTestStore();
const base = { store, principalId: 'merchant-1', model: 'qwen-plus', maxTokens: 500, dayKey: '2026-11-29', limits };
const first = await reserveAiQuota({ ...base, requestId: 'request_000000000001' });
assert.equal(first.allowed, true);
assert.equal((await reserveAiQuota({ ...base, requestId: 'request_000000000002' })).allowed, true);
assert.equal((await reserveAiQuota({ ...base, requestId: 'request_000000000003' })).reason, 'daily_request_quota_exceeded');
assert.equal((await settleAiQuota({ store, reservationId: first.reservationId, actualTokens: 120 })).settled, true);
assert.equal((await settleAiQuota({ store, reservationId: first.reservationId, actualTokens: 120 })).settled, false);
const second = await reserveAiQuota({ ...base, requestId: 'request_000000000004' });
assert.equal(second.allowed, false, 'settled token usage must count against the daily token cap');
const third = await reserveAiQuota({ ...base, requestId: 'request_000000000005', maxTokens: 100 });
assert.equal(third.allowed, false, 'daily request quota remains exhausted');
assert.equal((await reserveAiQuota({ ...base, requestId: 'request_000000000006', store: null })).reason, 'atomic_quota_store_required');
assert.equal((await reserveAiQuota({ ...base, requestId: 'bad' })).reason, 'invalid_request_id');
assert.equal((await reserveAiQuota({ ...base, dayKey: 'today' })).reason, 'trusted_day_key_required');

const releaseStore = createAtomicTestStore();
const pending = await reserveAiQuota({ ...base, store: releaseStore, requestId: 'request_000000000007' });
assert.equal(pending.allowed, true);
assert.equal((await releaseAiQuota({ store: releaseStore, reservationId: pending.reservationId })).released, true);
assert.equal((await releaseAiQuota({ store: releaseStore, reservationId: pending.reservationId })).released, false);
const afterRelease = await reserveAiQuota({ ...base, store: releaseStore, requestId: 'request_000000000008' });
assert.equal(afterRelease.allowed, true, 'released reservation should return its request and token reservation');
assert.equal((await settleAiQuota({ store: releaseStore, reservationId: afterRelease.reservationId, actualTokens: 501 })).settled, false);

const concurrencyStore = createAtomicTestStore();
const concurrent = await Promise.all(Array.from({ length: 8 }, (_, index) =>
  reserveAiQuota({ ...base, store: concurrencyStore, requestId: 'concurrent_request_' + String(index).padStart(4, '0') })
));
assert.equal(concurrent.filter((item) => item.allowed).length, 2, 'atomic adapter must enforce request cap under concurrent reservations');
console.log('AI quota ledger contract tests passed');
