import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { createMerchantSession, merchantSessionCookie, verifyMerchantSession } from '../server/ai-gateway/session-auth.mjs';

const secret = randomBytes(32).toString('hex');
const csrf = randomBytes(24).toString('base64url');
const sessionId = randomBytes(24).toString('base64url');
const now = 1_800_000_000;
function signedSession(overrides = {}) {
  const payload = { sub: 'merchant-123', sid: sessionId, iat: now - 60, exp: now + 3600, iss: 'xiaozhi-video', aud: 'merchant-ai', csrf, ...overrides };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(`primary.${encoded}`).digest('base64url');
  return `primary.${encoded}.${signature}`;
}
function verify(token, csrfToken = csrf, options = {}) {
  return verifyMerchantSession({ cookieHeader: `xz_merchant_session=${token}`, csrfToken, secret, nowSeconds: now, ...options });
}

const issued = createMerchantSession({ principalId: 'merchant-issued-9', secret, nowSeconds: now, ttlSeconds: 1800 });
assert.equal(issued.expiresAt, now + 1800);
assert.match(issued.cookie, /HttpOnly; Secure; SameSite=Strict/);
assert.equal(verifyMerchantSession({ cookieHeader: issued.cookie, csrfToken: issued.csrfToken, secret, nowSeconds: now }).principalId, 'merchant-issued-9');
assert.throws(() => createMerchantSession({ principalId: 'merchant', secret: 'short', nowSeconds: now }), /at least 32 bytes/);
assert.throws(() => createMerchantSession({ principalId: '', secret, nowSeconds: now }), /verified merchant principal/);
assert.throws(() => createMerchantSession({ principalId: 'merchant', secret, nowSeconds: now, ttlSeconds: 30 }), /lifetime/);
assert.equal(verify(signedSession()).authenticated, true);
assert.equal(verify(signedSession()).principalId, 'merchant-123');
assert.equal(verify(signedSession()).keyId, 'primary');
assert.equal(verify(signedSession(), csrf, { revokedSessionIds: new Set([sessionId]) }).reason, 'session_revoked');
const rotated = createMerchantSession({ principalId: 'merchant-rotated', secret, keyId: 'key-2026-11', nowSeconds: now });
assert.equal(verifyMerchantSession({ cookieHeader: rotated.cookie, csrfToken: rotated.csrfToken, keyring: { 'key-2026-11': secret }, nowSeconds: now }).principalId, 'merchant-rotated');
assert.equal(verifyMerchantSession({ cookieHeader: rotated.cookie, csrfToken: rotated.csrfToken, keyring: { primary: secret }, nowSeconds: now }).authenticated, false);
assert.equal(verify(signedSession(), 'wrong-csrf').reason, 'csrf_token_invalid');
const validToken = signedSession();
const [validKeyId, validPayload, validSignature] = validToken.split('.');
const changedSignature = `${validSignature[0] === 'A' ? 'B' : 'A'}${validSignature.slice(1)}`;
const tamperedToken = `${validKeyId}.${validPayload}.${changedSignature}`;
assert.equal(verify(tamperedToken).reason, 'session_signature_invalid');
assert.equal(verify(signedSession({ exp: now })).reason, 'session_claims_invalid_or_expired');
assert.equal(verify(signedSession({ iat: now + 120 })).reason, 'session_claims_invalid_or_expired');
assert.equal(verify(signedSession({ exp: now + 90000 })).reason, 'session_claims_invalid_or_expired');
assert.equal(verify(signedSession({ aud: 'other' })).reason, 'session_claims_invalid_or_expired');
assert.equal(verify(signedSession(), csrf, { secret: 'too-short' }).reason, 'session_verifier_not_configured');
assert.equal(verifyMerchantSession({ cookieHeader: 'xz_merchant_session=a.b; xz_merchant_session=c.d', csrfToken: csrf, secret, nowSeconds: now }).authenticated, false);
assert.match(merchantSessionCookie(signedSession(), 3600), /HttpOnly; Secure; SameSite=Strict/);
assert.throws(() => merchantSessionCookie('bad;cookie', 3600), /Invalid/);
assert.throws(() => merchantSessionCookie(signedSession(), 90000), /Invalid/);
console.log('Merchant session authentication tests passed');