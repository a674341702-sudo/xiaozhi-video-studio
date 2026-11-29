import { verifyMerchantSession, merchantSessionCookie, MERCHANT_SESSION_COOKIE_NAME } from './session-auth.mjs';

/** Verify the signed cookie and consult durable revocation state. Fails closed if storage is absent. */
export async function verifyMerchantSessionWithStore({ cookieHeader, csrfToken, sessionStore, sessionOptions } = {}) {
  if (!sessionStore || typeof sessionStore.isRevoked !== 'function') {
    return { authenticated: false, reason: 'session_store_unavailable' };
  }
  const session = verifyMerchantSession({ cookieHeader, csrfToken, ...(sessionOptions || {}) });
  if (!session.authenticated) return session;
  try {
    if (await sessionStore.isRevoked(session.sessionId)) return { authenticated: false, reason: 'session_revoked' };
  } catch {
    return { authenticated: false, reason: 'session_store_unavailable' };
  }
  return session;
}

/** Revoke the current valid session on logout and return a clearing cookie. */
export async function revokeMerchantSession({ cookieHeader, csrfToken, sessionStore, sessionOptions } = {}) {
  const session = await verifyMerchantSessionWithStore({ cookieHeader, csrfToken, sessionStore, sessionOptions });
  if (!session.authenticated) return { success: false, statusCode: session.reason === 'session_store_unavailable' ? 503 : 401, reason: session.reason };
  if (typeof sessionStore.revoke !== 'function') return { success: false, statusCode: 503, reason: 'session_store_unavailable' };
  try {
    await sessionStore.revoke(session.sessionId, session.expiresAt);
    return {
      success: true,
      statusCode: 200,
      sessionId: session.sessionId,
      clearCookie: `${MERCHANT_SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`
    };
  } catch {
    return { success: false, statusCode: 503, reason: 'session_store_unavailable' };
  }
}
