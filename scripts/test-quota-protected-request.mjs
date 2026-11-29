import assert from 'node:assert/strict';
import { runQuotaProtectedAiRequest } from '../server/ai-gateway/quota-protected-request.mjs';

function makeStore({ reserve = { allowed: true, requestId: 'request_000000000001', reservationId: 'reservation-1' }, settle = { settled: true }, release = { released: true } } = {}) {
  const calls = [];
  return {
    calls,
    async reserveAtomic(input) { calls.push(['reserve', input]); return reserve; },
    async settleAtomic(input) { calls.push(['settle', input]); return settle; },
    async releaseAtomic(input) { calls.push(['release', input]); return release; }
  };
}
const common = {
  principalId: 'merchant-1', requestId: 'request_000000000001',
  dayKey: '2026-11-29', model: 'qwen3.7-plus', maxTokens: 500,
  limits: { allowedModels: ['qwen3.7-plus'], maxTokensPerRequest: 1000, dailyRequests: 20, dailyTokens: 12000 },
  getActualTokens: (result) => result.usage.total_tokens
};
{
  const store = makeStore();
  const result = await runQuotaProtectedAiRequest({ ...common, store, callProvider: async () => ({ text: 'ok', usage: { total_tokens: 120 } }) });
  assert.equal(result.success, true);
  assert.deepEqual(store.calls.map((x) => x[0]), ['reserve', 'settle']);
  assert.equal(store.calls[1][1].actualTokens, 120);
}
{
  const store = makeStore();
  const result = await runQuotaProtectedAiRequest({ ...common, store, callProvider: async () => { throw new Error('socket timeout'); } });
  assert.equal(result.reason, 'provider_outcome_unknown_pending_reconciliation');
  assert.deepEqual(store.calls.map((x) => x[0]), ['reserve'], 'timeouts and network errors may have reached the provider and must not release quota');
}
{
  const store = makeStore();
  const result = await runQuotaProtectedAiRequest({
    ...common, store,
    callProvider: async () => { throw new Error('provider rejected request before execution'); },
    isDefinitelyNonBillableError: (error) => error.message.includes('before execution')
  });
  assert.equal(result.reason, 'upstream_rejected_non_billable');
  assert.deepEqual(store.calls.map((x) => x[0]), ['reserve', 'release']);
}
{
  const store = makeStore({ release: { released: false, reason: 'db_down' } });
  const result = await runQuotaProtectedAiRequest({
    ...common, store,
    callProvider: async () => { throw new Error('provider rejected request before execution'); },
    isDefinitelyNonBillableError: () => true
  });
  assert.equal(result.reason, 'upstream_rejected_quota_release_failed');
}
{
  const store = makeStore({ settle: { settled: false, reason: 'db_down' } });
  const result = await runQuotaProtectedAiRequest({ ...common, store, callProvider: async () => ({ usage: { total_tokens: 120 } }) });
  assert.equal(result.reason, 'quota_settlement_failed_pending_reconciliation');
  assert.deepEqual(store.calls.map((x) => x[0]), ['reserve', 'settle'], 'never release quota after a possibly billable upstream success');
}
{
  const store = makeStore({ reserve: { allowed: false, reason: 'daily_token_quota_exceeded' } });
  let called = false;
  const result = await runQuotaProtectedAiRequest({ ...common, store, callProvider: async () => { called = true; } });
  assert.equal(result.reason, 'daily_token_quota_exceeded');
  assert.equal(called, false, 'provider must not run when quota reservation fails');
}
{
  const store = makeStore();
  const result = await runQuotaProtectedAiRequest({ ...common, store, callProvider: async () => ({ usage: {} }), getActualTokens: () => { throw new Error('missing usage'); } });
  assert.equal(result.reason, 'usage_unavailable_pending_reconciliation');
  assert.deepEqual(store.calls.map((x) => x[0]), ['reserve'], 'unknown usage must remain pending for reconciliation');
}
console.log('Quota-protected AI request lifecycle tests passed');
