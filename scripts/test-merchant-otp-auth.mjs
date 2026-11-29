import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { authenticateMerchantWithOtp } from '../server/ai-gateway/merchant-otp-auth.mjs';
import { verifyMerchantSession } from '../server/ai-gateway/session-auth.mjs';

const secret = randomBytes(32).toString('hex');
const sessionOptions = { secret, nowSeconds: 1_800_000_000, ttlSeconds: 900 };
const challengeId = 'challenge_123456789012';
let providerInput;
const attempts = [];
const rateLimitStore = { async consumeAttemptAtomic(input) { attempts.push(input); return { allowed: true }; } };
const rateLimitSecret = randomBytes(32).toString('hex');
const rateOptions = { rateLimitStore, rateLimitSecret, clientIp: '203.0.113.7', nowSeconds: 1_800_000_000 };
const provider = {
  async verifyOtp(input) {
    providerInput = input;
    return { verified: true, merchantId: 'trusted-merchant-42', phone: input.phone };
  }
};
const result = await authenticateMerchantWithOtp({
  phone: '+86 138 0013 8000', code: '123456', challengeId,
  identityProvider: provider, ...rateOptions, sessionOptions
});
assert.equal(result.success, true);
assert.equal(providerInput.phone, '13800138000');
assert.equal(providerInput.code, '123456');
assert.equal(providerInput.challengeId, challengeId);
assert.equal(attempts.length, 1);
assert.equal(attempts[0].challengeId, challengeId);
assert.equal(attempts[0].phoneKey.length, 64);
assert.equal(attempts[0].ipKey.length, 64);
assert.equal(verifyMerchantSession({
  cookieHeader: result.cookie, csrfToken: result.csrfToken, secret, nowSeconds: 1_800_000_000
}).principalId, 'trusted-merchant-42');
assert.equal('merchantId' in result, false, 'do not echo trusted principal to browser');

for (const input of [
  { phone: '123', code: '123456', challengeId, identityProvider: provider, ...rateOptions, sessionOptions },
  { phone: '13800138000', code: '12345', challengeId, identityProvider: provider, sessionOptions },
  { phone: '13800138000', code: '123456', challengeId: 'short', identityProvider: provider, sessionOptions }
]) {
  assert.equal((await authenticateMerchantWithOtp(input)).statusCode, 400);
}
assert.equal((await authenticateMerchantWithOtp({
  phone: '13800138000', code: '123456', challengeId, sessionOptions
})).reason, 'identity_provider_unavailable');
assert.equal((await authenticateMerchantWithOtp({
  phone: '13800138000', code: '123456', challengeId,
  identityProvider: { async verifyOtp() { return { verified: false }; }, ...rateOptions, sessionOptions
})).statusCode, 401);
assert.equal((await authenticateMerchantWithOtp({
  phone: '13800138000', code: '123456', challengeId,
  identityProvider: { async verifyOtp() { return { verified: true, merchantId: 'forged' }; }, ...rateOptions, sessionOptions
})).reason, 'identity_verification_failed');
assert.equal((await authenticateMerchantWithOtp({
  phone: '13800138000', code: '123456', challengeId,
  identityProvider: { async verifyOtp() { throw new Error('provider offline'); }, ...rateOptions, sessionOptions
})).statusCode, 503);
assert.equal((await authenticateMerchantWithOtp({
  phone: '13800138000', code: '123456', challengeId,
  identityProvider: provider, ...rateOptions, sessionOptions: { secret: 'short' }
})).reason, 'session_issuer_unavailable');
console.log('Merchant OTP identity boundary tests passed');
