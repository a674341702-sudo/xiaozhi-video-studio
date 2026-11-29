import assert from 'node:assert/strict';
import { validateMerchantAuthDependencies } from '../server/ai-gateway/merchant-auth-config.mjs';

const good = {
  allowedOrigin: 'https://studio.example.com',
  identityProvider: { async verifyOtp() {} },
  rateLimitStore: { async consumeAttemptAtomic() {} },
  rateLimitSecret: 'r'.repeat(32),
  sessionStore: { async isRevoked() { return false; }, async revoke() {} },
  sessionOptions: { secret: 's'.repeat(32), ttlSeconds: 3600 }
};
assert.deepEqual(validateMerchantAuthDependencies(good), { ready: true, errors: [] });
for (const key of Object.keys(good)) {
  const broken = { ...good };
  delete broken[key];
  const result = validateMerchantAuthDependencies(broken);
  assert.equal(result.ready, false, `missing ${key} must fail closed`);
  assert.ok(result.errors.length > 0);
}
for (const allowedOrigin of ['http://studio.example.com', 'https://studio.example.com/', '*', 'not-a-url']) {
  assert.equal(validateMerchantAuthDependencies({ ...good, allowedOrigin }).ready, false);
}
assert.equal(validateMerchantAuthDependencies({ ...good, rateLimitSecret: 'short' }).ready, false);
assert.equal(validateMerchantAuthDependencies({ ...good, sessionOptions: { secret: 'short' } }).ready, false);
assert.equal(validateMerchantAuthDependencies({ ...good, sessionOptions: { secret: 's'.repeat(32), ttlSeconds: 10 } }).ready, false);
assert.equal(validateMerchantAuthDependencies({ ...good, sessionOptions: { secret: 's'.repeat(32), keyId: 'bad.key' } }).ready, false);
assert.equal(validateMerchantAuthDependencies({ ...good, sessionOptions: { secret: 's'.repeat(32), issuer: '' } }).ready, false);
assert.equal(validateMerchantAuthDependencies({ ...good, sessionOptions: { secret: 's'.repeat(32), audience: 'x'.repeat(161) } }).ready, false);
console.log('Merchant auth dependency configuration tests passed');
