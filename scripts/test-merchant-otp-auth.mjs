import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { authenticateMerchantWithOtp } from '../server/ai-gateway/merchant-otp-auth.mjs';
import { verifyMerchantSession } from '../server/ai-gateway/session-auth.mjs';

const secret = randomBytes(32).toString('hex');
const rateLimitSecret = randomBytes(32).toString('hex');
const sessionOptions = { secret, nowSeconds: 1_800_000_000, ttlSeconds: 900 };
const challengeId = 'challenge_123456789012';
let providerInput;
const attempts = [];
const rateLimitStore = { async consumeAttemptAtomic(input) { attempts.push(input); return { allowed: true }; } };
const rateOptions = { rateLimitStore, rateLimitSecret, clientIp: '203.0.113.7', nowSeconds: 1_800_000_000 };
const provider = {
  async verifyOtp(input) {
    providerInput = input;
    return { verified: true, consumed: true, merchantId: 'trusted-merchant-42', phone: input.phone };
  }
};
const base = { phone: '+86 138 0013 8000', code: '123456', challengeId, identityProvider: provider, ...rateOptions, sessionOptions };
const result = await authenticateMerchantWithOtp(base);
assert.equal(result.success, true);
assert.equal(providerInput.phone, '13800138000');
assert.equal(providerInput.code, '123456');
assert.equal(providerInput.challengeId, challengeId);
assert.equal(providerInput.consumeChallenge, true);
assert.equal(attempts.length, 1);
assert.equal(attempts[0].challengeId, challengeId);
assert.equal(attempts[0].phoneKey.length, 64);
assert.equal(attempts[0].ipKey.length, 64);
assert.notEqual(attempts[0].phoneKey, '13800138000', 'store only a keyed phone digest');
assert.equal(verifyMerchantSession({
  cookieHeader: result.cookie, csrfToken: result.csrfToken, secret, nowSeconds: 1_800_000_000
}).principalId, 'trusted-merchant-42');
assert.equal('merchantId' in result, false, 'do not echo trusted principal to browser');

for (const patch of [
  { phone: '123' },
  { code: '12345' },
  { challengeId: 'short' }
]) {
  assert.equal((await authenticateMerchantWithOtp({ ...base, ...patch })).statusCode, 400);
}
assert.equal((await authenticateMerchantWithOtp({
  phone: '13800138000', code: '123456', challengeId, identityProvider: provider, sessionOptions
})).reason, 'otp_rate_limit_unavailable');
assert.equal((await authenticateMerchantWithOtp({
  ...base, clientIp: undefined
})).reason, 'otp_rate_limit_unavailable');
assert.equal((await authenticateMerchantWithOtp({
  ...base, clientIp: 'not-an-ip'
})).reason, 'otp_rate_limit_unavailable');
assert.equal((await authenticateMerchantWithOtp({
  ...base, rateLimitStore: { async consumeAttemptAtomic() { return { allowed: false }; } }
})).statusCode, 429);
assert.equal((await authenticateMerchantWithOtp({
  ...base, rateLimitStore: { async consumeAttemptAtomic() { throw new Error('db down'); } }
})).statusCode, 503);
assert.equal((await authenticateMerchantWithOtp({
  ...base, identityProvider: { async verifyOtp() { return { verified: false }; } }
})).statusCode, 401);
assert.equal((await authenticateMerchantWithOtp({
  ...base, identityProvider: { async verifyOtp(input) { return { verified: true, consumed: false, merchantId: 'trusted-merchant-42', phone: input.phone }; } }
})).reason, 'identity_verification_failed');

const consumedChallenges = new Set();
let replayProviderCalls = 0;
const oneTimeProvider = {
  async verifyOtp(input) {
    replayProviderCalls += 1;
    if (consumedChallenges.has(input.challengeId)) {
      return { verified: false, consumed: false };
    }
    // Models the identity provider's required atomic compare-and-consume operation.
    consumedChallenges.add(input.challengeId);
    return { verified: true, consumed: true, merchantId: 'one-time-merchant', phone: input.phone };
  }
};
const firstUse = await authenticateMerchantWithOtp({ ...base, identityProvider: oneTimeProvider });
const replayUse = await authenticateMerchantWithOtp({ ...base, identityProvider: oneTimeProvider });
assert.equal(firstUse.success, true);
assert.equal(replayUse.statusCode, 401, 'a consumed OTP challenge must not issue a second session');
assert.equal(replayUse.reason, 'identity_verification_failed');
assert.equal(replayProviderCalls, 2);
assert.equal('cookie' in replayUse, false, 'replayed challenge must not receive a session cookie');

for (const invalidIdentity of [
  { verified: true, consumed: true, merchantId: '  ', phone: '13800138000' },
  { verified: true, consumed: true, merchantId: 'merchant-1', phone: '13900139000' },
  { verified: true, consumed: true, merchantId: 'x'.repeat(161), phone: '13800138000' }
]) {
  const rejected = await authenticateMerchantWithOtp({
    ...base,
    identityProvider: { async verifyOtp() { return invalidIdentity; } }
  });
  assert.equal(rejected.statusCode, 401);
  assert.equal('cookie' in rejected, false);
}
assert.equal((await authenticateMerchantWithOtp({
  ...base, identityProvider: { async verifyOtp() { return { verified: true, consumed: true, merchantId: 'forged' }; } }
})).reason, 'identity_verification_failed');
assert.equal((await authenticateMerchantWithOtp({
  ...base, identityProvider: { async verifyOtp() { throw new Error('provider offline'); } }
})).statusCode, 503);
assert.equal((await authenticateMerchantWithOtp({
  ...base, sessionOptions: { secret: 'short' }
})).reason, 'session_issuer_unavailable');
console.log('Merchant OTP identity boundary tests passed');
