import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startAiGateway } from '../server/ai-gateway/server.mjs';

const secret = randomBytes(32).toString('hex');
const rateLimitSecret = randomBytes(32).toString('hex');
const revoked = new Set();
const reservations = [];
const settlements = [];
let otpCalls = 0;
let providerCalls = 0;
const sessionStore = {
  async isRevoked(id) { return revoked.has(id); },
  async revoke(id) { revoked.add(id); }
};
const merchantAuthDependencies = {
  allowedOrigin: 'https://studio.example.com',
  identityProvider: {
    async verifyOtp({ phone, code, challengeId, consumeChallenge }) {
      otpCalls += 1;
      assert.equal(phone, '13800138000');
      assert.equal(code, '123456');
      assert.equal(challengeId, 'challenge_e2e_123456789');
      assert.equal(consumeChallenge, true);
      return { verified: true, consumed: true, merchantId: 'merchant-e2e-001', phone };
    }
  },
  rateLimitStore: { async consumeAttemptAtomic() { return { allowed: true }; } },
  rateLimitSecret,
  sessionStore,
  sessionOptions: { secret, ttlSeconds: 900 }
};
const merchantAiDependencies = {
  allowedOrigin: 'https://studio.example.com',
  sessionOptions: { secret },
  sessionStore,
  quotaStore: {
    async reserveAtomic(input) {
      reservations.push(input);
      return { allowed: true, requestId: input.requestId, reservationId: `res-${reservations.length}` };
    },
    async settleAtomic(input) {
      settlements.push(input);
      return { settled: true };
    },
    async releaseAtomic() { return { released: true }; }
  },
  limits: { allowedModels: ['qwen3.7-plus'], maxTokensPerRequest: 1000, dailyRequests: 20, dailyTokens: 12000 },
  getDayKey: () => '2026-11-29',
  callProvider: async (payload) => {
    providerCalls += 1;
    assert.equal(payload.messages[0].content, 'write a shop video script');
    return { content: 'Here is your shop video script.', model: payload.model, usage: { total_tokens: 17 } };
  },
  getActualTokens: (result) => result.usage.total_tokens
};

const server = startAiGateway({ port: 0, host: '127.0.0.1', merchantAuthDependencies, merchantAiDependencies });
try {
  await new Promise((resolve, reject) => {
    if (server.listening) return resolve();
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;
  const commonHeaders = { Origin: 'https://studio.example.com', 'Sec-Fetch-Site': 'same-origin' };

  const loginResponse = await fetch(`${base}/api/merchant/login`, {
    method: 'POST',
    headers: { ...commonHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: '13800138000', code: '123456', challengeId: 'challenge_e2e_123456789' })
  });
  assert.equal(loginResponse.status, 200);
  const login = await loginResponse.json();
  const cookie = loginResponse.headers.get('set-cookie');
  assert.equal(login.success, true);
  assert.ok(cookie?.includes('HttpOnly'));
  assert.equal(otpCalls, 1);

  const aiResponse = await fetch(`${base}/api/merchant/ai/chat`, {
    method: 'POST',
    headers: { ...commonHeaders, 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': login.csrfToken },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'write a shop video script' }] })
  });
  assert.equal(aiResponse.status, 200);
  const ai = await aiResponse.json();
  assert.equal(ai.success, true);
  assert.equal(ai.content, 'Here is your shop video script.');
  assert.equal(ai.usage.actualTokens, 17);
  assert.equal(reservations.length, 1);
  assert.equal(reservations[0].principalId, 'merchant-e2e-001');
  assert.equal(settlements.length, 1);
  assert.equal(settlements[0].actualTokens, 17);
  assert.equal(providerCalls, 1);

  const logoutResponse = await fetch(`${base}/api/merchant/logout`, {
    method: 'POST',
    headers: { ...commonHeaders, Cookie: cookie, 'X-CSRF-Token': login.csrfToken }
  });
  assert.equal(logoutResponse.status, 200);
  assert.equal((await logoutResponse.json()).success, true);

  const replayResponse = await fetch(`${base}/api/merchant/ai/chat`, {
    method: 'POST',
    headers: { ...commonHeaders, 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': login.csrfToken },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'write a shop video script' }] })
  });
  assert.equal(replayResponse.status, 401);
  assert.equal(reservations.length, 1, 'revoked session must not reserve additional quota');
  assert.equal(providerCalls, 1, 'revoked session must not call the provider');
  console.log('Merchant login → AI → quota settlement → logout → revoked-session end-to-end tests passed');
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
