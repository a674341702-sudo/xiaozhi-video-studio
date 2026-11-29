import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createMerchantSession } from '../server/ai-gateway/session-auth.mjs';
import { runAuthenticatedMerchantAiRequest } from '../server/ai-gateway/authenticated-merchant-request.mjs';

const secret = randomBytes(32).toString('hex');
const issued = createMerchantSession({ principalId: 'verified-merchant-7', secret, nowSeconds: 1_800_000_000 });
const calls = [];
const revokedSessions = new Set();
const sessionStore = { async isRevoked(id) { return revokedSessions.has(id); }, async revoke(id) { revokedSessions.add(id); } };
const store = {
  async reserveAtomic(input) {
    calls.push(['reserve', input]);
    return { allowed: true, requestId: input.requestId, reservationId: 'reservation-1' };
  },
  async settleAtomic(input) { calls.push(['settle', input]); return { settled: true }; },
  async releaseAtomic(input) { calls.push(['release', input]); return { released: true }; }
};
const common = {
  cookieHeader: issued.cookie,
  csrfToken: issued.csrfToken,
  sessionOptions: { secret, nowSeconds: 1_800_000_000 },
  sessionStore,
  quotaStore: store,
  requestId: 'request_000000000001',
  dayKey: '2026-11-29',
  model: 'qwen3.7-plus',
  maxTokens: 500,
  limits: { allowedModels: ['qwen3.7-plus'], maxTokensPerRequest: 1000, dailyRequests: 20, dailyTokens: 12000 },
  callProvider: async () => ({ usage: { total_tokens: 100 } }),
  getActualTokens: (result) => result.usage.total_tokens
};
{
  const result = await runAuthenticatedMerchantAiRequest({ ...common, principalId: 'attacker-controlled-id' });
  assert.equal(result.success, true);
  assert.equal(result.principalId, 'verified-merchant-7');
  assert.equal(calls[0][1].principalId, 'verified-merchant-7', 'quota principal must come from signed session only');
}
{
  calls.length = 0;
  const result = await runAuthenticatedMerchantAiRequest({ ...common, csrfToken: 'wrong' });
  assert.equal(result.statusCode, 401);
  assert.equal(calls.length, 0, 'unauthenticated request must not touch quota store or provider');
}
{
  calls.length = 0;
  revokedSessions.add((await import('../server/ai-gateway/session-auth.mjs')).verifyMerchantSession({
    cookieHeader: issued.cookie, csrfToken: issued.csrfToken, secret, nowSeconds: 1_800_000_000
  }).sessionId);
  const revoked = await runAuthenticatedMerchantAiRequest(common);
  assert.equal(revoked.statusCode, 401);
  assert.equal(revoked.reason, 'session_revoked');
  assert.equal(calls.length, 0, 'revoked sessions must not touch quota or provider');
  revokedSessions.clear();
}
{
  calls.length = 0;
  const result = await runAuthenticatedMerchantAiRequest({ ...common, cookieHeader: '' });
  assert.equal(result.statusCode, 401);
  assert.equal(calls.length, 0);
}
{
  const limitedStore = { async reserveAtomic() { return { allowed: false, reason: 'daily_token_quota_exceeded' }; } };
  const result = await runAuthenticatedMerchantAiRequest({ ...common, quotaStore: limitedStore });
  assert.equal(result.statusCode, 429);
}
{
  const unavailableStore = { async reserveAtomic() { throw new Error('database offline'); } };
  const result = await runAuthenticatedMerchantAiRequest({ ...common, quotaStore: unavailableStore });
  assert.equal(result.statusCode, 503);
}

{
  calls.length = 0;
  const result = await runAuthenticatedMerchantAiRequest({
    ...common,
    callProvider: async () => { throw new Error('socket timeout'); }
  });
  assert.equal(result.statusCode, 503);
  assert.equal(result.reason, 'provider_outcome_unknown_pending_reconciliation');
  assert.deepEqual(calls.map((entry) => entry[0]), ['reserve'], 'unknown provider outcome must keep reservation pending');
}
{
  calls.length = 0;
  const result = await runAuthenticatedMerchantAiRequest({
    ...common,
    callProvider: async () => { throw new Error('rejected before execution'); },
    isDefinitelyNonBillableError: (error) => error.message === 'rejected before execution'
  });
  assert.equal(result.statusCode, 502);
  assert.equal(result.reason, 'upstream_rejected_non_billable');
  assert.deepEqual(calls.map((entry) => entry[0]), ['reserve', 'release']);
}


{
  calls.length = 0;
  const result = await runAuthenticatedMerchantAiRequest({
    ...common,
    callProvider: async () => ({ usage: null }),
    getActualTokens: (providerResult) => providerResult.usage?.total_tokens
  });
  assert.equal(result.statusCode, 503);
  assert.equal(result.reason, 'quota_settlement_failed_pending_reconciliation');
  assert.deepEqual(calls.map((entry) => entry[0]), ['reserve'], 'missing provider usage must never be settled as zero tokens');
}

console.log('Authenticated merchant quota request tests passed');
