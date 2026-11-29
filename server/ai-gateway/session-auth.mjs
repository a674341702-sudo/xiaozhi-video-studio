import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'xz_merchant_session';
const DEFAULT_ISSUER = 'xiaozhi-video';
const DEFAULT_AUDIENCE = 'merchant-ai';

function decodeBase64Url(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try { return Buffer.from(value, 'base64url'); } catch { return null; }
}

function readCookie(cookieHeader, name) {
  if (typeof cookieHeader !== 'string' || cookieHeader.length > 8192) return null;
  const matches = cookieHeader.split(';').map((part) => part.trim()).filter((part) => part.startsWith(`${name}=`));
  if (matches.length !== 1) return null;
  return matches[0].slice(name.length + 1);
}

/** Verify a server-signed merchant session. The signing secret must never reach a browser. */
export function verifyMerchantSession({
  cookieHeader,
  csrfToken,
  secret = process.env.MERCHANT_SESSION_SECRET,
  nowSeconds = Math.floor(Date.now() / 1000),
  issuer = DEFAULT_ISSUER,
  audience = DEFAULT_AUDIENCE
} = {}) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) return { authenticated: false, reason: 'session_verifier_not_configured' };
  const token = readCookie(cookieHeader, COOKIE_NAME);
  if (!token || token.length > 4096) return { authenticated: false, reason: 'session_cookie_missing_or_invalid' };
  const parts = token.split('.');
  if (parts.length !== 2) return { authenticated: false, reason: 'session_token_malformed' };
  const payloadBytes = decodeBase64Url(parts[0]);
  const signature = decodeBase64Url(parts[1]);
  if (!payloadBytes || !signature || signature.length !== 32) return { authenticated: false, reason: 'session_token_malformed' };
  const expected = createHmac('sha256', secret).update(parts[0]).digest();
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return { authenticated: false, reason: 'session_signature_invalid' };
  let payload;
  try { payload = JSON.parse(payloadBytes.toString('utf8')); } catch { return { authenticated: false, reason: 'session_payload_invalid' }; }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      typeof payload.sub !== 'string' || !payload.sub.trim() || payload.sub.length > 160 ||
      !Number.isInteger(payload.iat) || !Number.isInteger(payload.exp) ||
      payload.iat > nowSeconds + 60 || payload.exp <= nowSeconds || payload.exp <= payload.iat ||
      payload.exp - payload.iat > 86400 || payload.iss !== issuer || payload.aud !== audience ||
      typeof payload.csrf !== 'string' || payload.csrf.length < 32 || payload.csrf.length > 256) {
    return { authenticated: false, reason: 'session_claims_invalid_or_expired' };
  }
  if (typeof csrfToken !== 'string' || csrfToken.length !== payload.csrf.length) return { authenticated: false, reason: 'csrf_token_invalid' };
  const suppliedCsrf = Buffer.from(csrfToken);
  const expectedCsrf = Buffer.from(payload.csrf);
  if (!timingSafeEqual(suppliedCsrf, expectedCsrf)) return { authenticated: false, reason: 'csrf_token_invalid' };
  return { authenticated: true, principalId: payload.sub, expiresAt: payload.exp };
}

export function merchantSessionCookie(token, maxAgeSeconds) {
  if (typeof token !== 'string' || !token || /[;\r\n]/.test(token) || !Number.isInteger(maxAgeSeconds) || maxAgeSeconds < 1 || maxAgeSeconds > 86400) {
    throw new Error('Invalid merchant session cookie parameters');
  }
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}


/**
 * Issue a short-lived session only after an upstream identity provider has
 * authenticated the person. This helper does not authenticate credentials.
 */
export function createMerchantSession({
  principalId,
  secret = process.env.MERCHANT_SESSION_SECRET,
  nowSeconds = Math.floor(Date.now() / 1000),
  ttlSeconds = 3600,
  issuer = DEFAULT_ISSUER,
  audience = DEFAULT_AUDIENCE
} = {}) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) throw new Error('Merchant session signing secret must be at least 32 bytes');
  if (typeof principalId !== 'string' || !principalId.trim() || principalId.length > 160) throw new Error('A verified merchant principal is required');
  if (!Number.isInteger(nowSeconds) || nowSeconds < 0 || !Number.isInteger(ttlSeconds) || ttlSeconds < 60 || ttlSeconds > 86400) throw new Error('Invalid merchant session lifetime');
  const csrfToken = randomBytes(32).toString('base64url');
  const payload = { sub: principalId.trim(), iat: nowSeconds, exp: nowSeconds + ttlSeconds, iss: issuer, aud: audience, csrf: csrfToken };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(encoded).digest('base64url');
  const token = `${encoded}.${signature}`;
  return { token, csrfToken, expiresAt: payload.exp, cookie: merchantSessionCookie(token, ttlSeconds) };
}

export const MERCHANT_SESSION_COOKIE_NAME = COOKIE_NAME;