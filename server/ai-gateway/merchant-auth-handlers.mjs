import { authenticateMerchantWithOtp } from './merchant-otp-auth.mjs';
import { revokeMerchantSession } from './session-lifecycle.mjs';

const NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'Pragma': 'no-cache',
  'Content-Type': 'application/json; charset=utf-8'
});

/**
 * Framework-neutral login handler composition.
 * The caller must pass clientIp from a trusted proxy adapter, never directly from
 * an arbitrary forwarded header. This module does not send SMS or register routes.
 */
export async function handleMerchantLogin({
  body,
  clientIp,
  identityProvider,
  rateLimitStore,
  rateLimitSecret,
  sessionStore,
  sessionOptions
} = {}) {
  if (!sessionStore || typeof sessionStore.isRevoked !== 'function' ||
      typeof sessionStore.revoke !== 'function') {
    return {
      statusCode: 503,
      headers: NO_STORE_HEADERS,
      body: { success: false, error: 'session_store_unavailable' }
    };
  }
  const result = await authenticateMerchantWithOtp({
    phone: body?.phone,
    code: body?.code,
    challengeId: body?.challengeId,
    clientIp,
    identityProvider,
    rateLimitStore,
    rateLimitSecret,
    sessionOptions
  });
  if (!result.success) {
    return {
      statusCode: result.statusCode,
      headers: NO_STORE_HEADERS,
      body: { success: false, error: result.reason }
    };
  }
  return {
    statusCode: 200,
    headers: {
      ...NO_STORE_HEADERS,
      'Set-Cookie': result.cookie
    },
    body: {
      success: true,
      csrfToken: result.csrfToken,
      expiresAt: result.expiresAt
    }
  };
}

/** Logout requires the session cookie and CSRF token, and clears the cookie only after durable revocation. */
export async function handleMerchantLogout({
  cookieHeader,
  csrfToken,
  sessionStore,
  sessionOptions
} = {}) {
  const result = await revokeMerchantSession({
    cookieHeader,
    csrfToken,
    sessionStore,
    sessionOptions
  });
  if (!result.success) {
    return {
      statusCode: result.statusCode,
      headers: NO_STORE_HEADERS,
      body: { success: false, error: result.reason }
    };
  }
  return {
    statusCode: 200,
    headers: {
      ...NO_STORE_HEADERS,
      'Set-Cookie': result.clearCookie
    },
    body: { success: true }
  };
}
