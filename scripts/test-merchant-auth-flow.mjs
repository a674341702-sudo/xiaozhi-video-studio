import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { handleMerchantLogin, handleMerchantLogout } from '../server/ai-gateway/merchant-auth-handlers.mjs';
import { runAuthenticatedMerchantAiRequest } from '../server/ai-gateway/authenticated-merchant-request.mjs';

const secret = randomBytes(32).toString('hex');
const rateLimitSecret = randomBytes(32).toString('hex');
const sessionOptions = { secret, nowSeconds: 1_800_000_000, ttlSeconds: 900 };
const revoked = new Set();
const sessionStore = {
  async isRevoked(id) { return revoked.has(id); },
  async revoke(id) { revoked.add(id); }
};
const rateLimitStore = { async consumeAttemptAtomic() { return { allowed: true }; } };
const identityProvider = {
  async verifyOtp({ phone, consumeChallenge }) {
    assert.equal(consumeChallenge, true);
    return { verified: true, consumed: true, merchantId: 'merchant-e2e-1', phone };
  }
};
const quotaEvents = [];
const quotaStore = {
  async reserveAtomic(input) {
    quotaEvents.push(['reserve', input.principalId]);
    return { allowed: true, requestId: input.requestId, reservationId: 'reservation-e2e-1' };
  },
  async settleAtomic(input) {
    quotaEvents.push(['settle', input.reservationId]);
    return { settled: true };
  },
  async releaseAtomic(input) {
    quotaEvents.push(['release', input.principalId]);
    return { released: true };
  }
};

const login = await handleMerchantLogin({
  body: { phone: '13800138000', code: '123456', challengeId: 'challenge_e2e_123456789' },
  clientIp: '203.0.113.10',
  identityProvider,
  rateLimitStore,
  rateLimitSecret,
  sessionStore,
  sessionOptions
});
assert.equal(login.statusCode, 200);

const request = await runAuthenticatedMerchantAiRequest({
  cookieHeader: login.headers['Set-Cookie'],
  csrfToken: login.body.csrfToken,
  sessionOptions,
  sessionStore,
  quotaStore,
  requestId: 'request_e2e_00000000001',
  dayKey: '2026-11-29',
  model: 'qwen3.7-plus',
  maxTokens: 300,
  limits: { allowedModels: ['qwen3.7-plus'], maxTokensPerRequest: 1000, dailyRequests: 20, dailyTokens: 12000 },
  callProvider: async () => ({ content: 'ok', usage: { totalTokens: 42 } }),
  getActualTokens: (result) => result.usage.totalTokens
});
assert.equal(request.success, true);
assert.deepEqual(quotaEvents, [['reserve', 'merchant-e2e-1'], ['settle', 'reservation-e2e-1']]);

const logout = await handleMerchantLogout({
  cookieHeader: login.headers['Set-Cookie'],
  csrfToken: login.body.csrfToken,
  sessionStore,
  sessionOptions
});
assert.equal(logout.statusCode, 200);

const afterLogout = await runAuthenticatedMerchantAiRequest({
  cookieHeader: login.headers['Set-Cookie'],
  csrfToken: login.body.csrfToken,
  sessionOptions,
  sessionStore,
  quotaStore,
  requestId: 'request_e2e_00000000002',
  dayKey: '2026-11-29',
  model: 'qwen3.7-plus',
  maxTokens: 300,
  limits: { allowedModels: ['qwen3.7-plus'], maxTokensPerRequest: 1000, dailyRequests: 20, dailyTokens: 12000 },
  callProvider: async () => { throw new Error('must never run after logout'); },
  getActualTokens: () => 1
});
assert.equal(afterLogout.statusCode, 401);
assert.equal(afterLogout.reason, 'session_revoked');
assert.equal(quotaEvents.length, 2, 'revoked session must not reserve quota or invoke provider');
console.log('Merchant login -> authenticated quota request -> logout flow tests passed');
