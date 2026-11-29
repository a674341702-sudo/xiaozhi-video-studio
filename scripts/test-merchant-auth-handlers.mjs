import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { handleMerchantLogin, handleMerchantLogout } from '../server/ai-gateway/merchant-auth-handlers.mjs';
import { verifyMerchantSession } from '../server/ai-gateway/session-auth.mjs';

const secret = randomBytes(32).toString('hex');
const rateLimitSecret = randomBytes(32).toString('hex');
const sessionOptions = { secret, nowSeconds: 1_800_000_000, ttlSeconds: 900 };
const revoked = new Set();
const sessionStore = {
  async isRevoked(id) { return revoked.has(id); },
  async revoke(id) { revoked.add(id); }
};
const rateLimitStore = { async consumeAttemptAtomic() { return { allowed: true }; } };
let providerCalls = 0;
const identityProvider = {
  async verifyOtp(input) {
    providerCalls += 1;
    assert.equal(input.consumeChallenge, true);
    return { verified: true, consumed: true, merchantId: 'merchant-handler-1', phone: input.phone };
  }
};
const body = { phone: '+86 138 0013 8000', code: '123456', challengeId: 'challenge_123456789012' };
const common = {
  body, clientIp: '203.0.113.9', identityProvider, rateLimitStore,
  rateLimitSecret, sessionStore, sessionOptions
};

const missingStore = await handleMerchantLogin({ ...common, sessionStore: null });
assert.equal(missingStore.statusCode, 503);
assert.equal(providerCalls, 0, 'login must fail before OTP provider if durable session storage is absent');

const login = await handleMerchantLogin(common);
assert.equal(login.statusCode, 200);
assert.equal(login.headers['Cache-Control'], 'no-store');
assert.match(login.headers['Set-Cookie'], /HttpOnly/);
assert.match(login.headers['Set-Cookie'], /Secure/);
assert.equal(login.body.success, true);
assert.ok(login.body.csrfToken);
assert.equal('merchantId' in login.body, false);
const session = verifyMerchantSession({
  cookieHeader: login.headers['Set-Cookie'],
  csrfToken: login.body.csrfToken,
  secret,
  nowSeconds: 1_800_000_000
});
assert.equal(session.principalId, 'merchant-handler-1');

const badLogin = await handleMerchantLogin({ ...common, body: { ...body, code: 'wrong' } });
assert.equal(badLogin.statusCode, 400);
assert.equal('Set-Cookie' in badLogin.headers, false);

const logoutWithoutCsrf = await handleMerchantLogout({
  cookieHeader: login.headers['Set-Cookie'], csrfToken: 'wrong', sessionStore, sessionOptions
});
assert.equal(logoutWithoutCsrf.statusCode, 401);
assert.equal('Set-Cookie' in logoutWithoutCsrf.headers, false);

const logout = await handleMerchantLogout({
  cookieHeader: login.headers['Set-Cookie'],
  csrfToken: login.body.csrfToken,
  sessionStore,
  sessionOptions
});
assert.equal(logout.statusCode, 200);
assert.equal(logout.headers['Cache-Control'], 'no-store');
assert.match(logout.headers['Set-Cookie'], /Max-Age=0/);
assert.equal(logout.body.success, true);
assert.equal(revoked.has(session.sessionId), true);

const secondLogout = await handleMerchantLogout({
  cookieHeader: login.headers['Set-Cookie'],
  csrfToken: login.body.csrfToken,
  sessionStore,
  sessionOptions
});
assert.equal(secondLogout.statusCode, 401, 'revoked session cannot be logged out as if still active');

const unavailableLogout = await handleMerchantLogout({
  cookieHeader: login.headers['Set-Cookie'],
  csrfToken: login.body.csrfToken,
  sessionStore: { async isRevoked() { throw new Error('offline'); } },
  sessionOptions
});
assert.equal(unavailableLogout.statusCode, 503);
console.log('Merchant login/logout handler composition tests passed');
