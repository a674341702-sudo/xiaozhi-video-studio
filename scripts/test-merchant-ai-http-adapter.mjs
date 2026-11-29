import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createMerchantSession, verifyMerchantSession } from '../server/ai-gateway/session-auth.mjs';
import { handleMerchantAiHttpRequest } from '../server/ai-gateway/merchant-ai-http-adapter.mjs';

const secret = randomBytes(32).toString('hex');
const issued = createMerchantSession({ principalId: 'verified-merchant-http', secret, nowSeconds: 1_800_000_000 });
const issuedSession = verifyMerchantSession({ cookieHeader: issued.cookie, csrfToken: issued.csrfToken, secret, nowSeconds: 1_800_000_000 });
assert.equal(issuedSession.authenticated, true);
const calls = [];
const revoked = new Set();
const sessionStore = { async isRevoked(id) { return revoked.has(id); }, async revoke(id) { revoked.add(id); } };
const quotaStore = {
  async reserveAtomic(input) { calls.push(['reserve', input]); return { allowed: true, requestId: input.requestId, reservationId: 'reservation-http' }; },
  async settleAtomic(input) { calls.push(['settle', input]); return { settled: true }; },
  async releaseAtomic(input) { calls.push(['release', input]); return { released: true }; }
};
let providerCalls = 0;
const dependencies = {
  allowedOrigin: 'https://studio.example.com',
  sessionOptions: { secret, nowSeconds: 1_800_000_000 },
  sessionStore,
  quotaStore,
  limits: { allowedModels: ['qwen3.7-plus'], maxTokensPerRequest: 1000, dailyRequests: 20, dailyTokens: 12000 },
  getDayKey: () => '2026-11-29',
  callProvider: async (payload) => { providerCalls += 1; assert.equal(payload.messages[0].content, 'hello'); return { content: 'world', model: payload.model, usage: { total_tokens: 7 } }; },
  getActualTokens: (result) => result.usage.total_tokens
};
const makeRequest = ({ cookie = issued.cookie, csrf = issued.csrfToken, body = { messages: [{ role: 'user', content: 'hello' }] }, origin = 'https://studio.example.com' } = {}) => ({
  method: 'POST',
  url: '/api/merchant/ai/chat',
  headers: { origin, 'sec-fetch-site': 'same-origin', cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' },
  async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify(body)); }
});

{
  const response = await handleMerchantAiHttpRequest(makeRequest(), dependencies);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.content, 'world');
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(calls[0][1].principalId, 'verified-merchant-http');
  assert.equal(providerCalls, 1);
}
{
  calls.length = 0;
  const response = await handleMerchantAiHttpRequest(makeRequest({ cookie: '' }), dependencies);
  assert.equal(response.statusCode, 401);
  assert.equal(calls.length, 0);
  assert.equal(providerCalls, 1);
}
{
  calls.length = 0;
  const response = await handleMerchantAiHttpRequest(makeRequest({ csrf: 'wrong' }), dependencies);
  assert.equal(response.statusCode, 401);
  assert.equal(calls.length, 0);
}
{
  calls.length = 0;
  const response = await handleMerchantAiHttpRequest(makeRequest({ origin: 'https://attacker.example' }), dependencies);
  assert.equal(response.statusCode, 403);
  assert.equal(calls.length, 0);
}
{
  calls.length = 0;
  const response = await handleMerchantAiHttpRequest(makeRequest({ body: { messages: [], principalId: 'attacker' } }), dependencies);
  assert.equal(response.statusCode, 400);
  assert.equal(calls.length, 0);
}
{
  calls.length = 0;
  const response = await handleMerchantAiHttpRequest(makeRequest(), { ...dependencies, quotaStore: null });
  assert.equal(response.statusCode, 503);
  assert.equal(calls.length, 0);
}
{
  const response = await handleMerchantAiHttpRequest(makeRequest(), {
    ...dependencies,
    quotaStore: {
      async reserveAtomic() { throw new Error('database credentials or SQL details must not leak'); }
    }
  });
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.body, { success: false, error: 'quota_store_unavailable' });
  assert.equal(JSON.stringify(response).includes('database credentials'), false);
}
{
  const response = await handleMerchantAiHttpRequest(makeRequest(), {
    ...dependencies,
    callProvider: async () => { throw new Error('upstream secret detail'); }
  });
  assert.equal(response.statusCode, 503);
  assert.equal(response.body.error, 'provider_outcome_unknown_pending_reconciliation');
  assert.equal(JSON.stringify(response).includes('upstream secret detail'), false);
}
{
  calls.length = 0;
  const denied = await handleMerchantAiHttpRequest(makeRequest(), {
    ...dependencies,
    quotaStore: {
      async reserveAtomic(input) {
        calls.push(['reserve-denied', input]);
        return { allowed: false, reason: 'daily_request_quota_exceeded' };
      }
    }
  });
  assert.equal(denied.statusCode, 429);
  assert.equal(denied.body.error, 'daily_request_quota_exceeded');
  assert.equal(providerCalls, 1, 'quota denial must not invoke the model provider');
  assert.equal(calls.length, 1);
}
{
  calls.length = 0;
  revoked.add(issuedSession.sessionId);
  const response = await handleMerchantAiHttpRequest(makeRequest(), dependencies);
  assert.equal(response.statusCode, 401);
  assert.equal(response.body.error, 'session_revoked');
  assert.equal(calls.length, 0, 'revoked sessions must not reserve quota');
  assert.equal(providerCalls, 1, 'revoked sessions must not invoke the model provider');
  revoked.delete(issuedSession.sessionId);
}
{
  calls.length = 0;
  const response = await handleMerchantAiHttpRequest(makeRequest({
    body: { messages: [{ role: 'user', content: 'hello' }], principalId: 'attacker-selected-merchant' }
  }), dependencies);
  assert.equal(response.statusCode, 200);
  assert.equal(calls[0][1].principalId, 'verified-merchant-http');
  assert.notEqual(calls[0][1].principalId, 'attacker-selected-merchant');
}
console.log('Authenticated merchant AI HTTP adapter tests passed');
