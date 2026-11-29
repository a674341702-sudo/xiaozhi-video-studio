import { createMerchantSession } from './session-auth.mjs';

function normalizeMainlandPhone(value) {
  if (typeof value !== 'string') return null;
  const phone = value.replace(/[\s-]/g, '');
  const mainlandPhone = phone.replace(/^\\+86/, '');
  return /^1[3-9]\d{9}$/.test(mainlandPhone) ? mainlandPhone : null;
}

/**
 * Verify an OTP through an explicitly injected trusted identity provider.
 * This module does not send SMS, store OTPs, or trust a client-supplied merchant ID.
 */
export async function authenticateMerchantWithOtp({
  phone,
  code,
  challengeId,
  identityProvider,
  sessionOptions
} = {}) {
  const normalizedPhone = normalizeMainlandPhone(phone);
  if (!normalizedPhone || typeof code !== 'string' || !/^\d{6}$/.test(code) ||
      typeof challengeId !== 'string' || !/^[A-Za-z0-9_-]{16,160}$/.test(challengeId)) {
    return { success: false, statusCode: 400, reason: 'invalid_login_input' };
  }
  if (!identityProvider || typeof identityProvider.verifyOtp !== 'function') {
    return { success: false, statusCode: 503, reason: 'identity_provider_unavailable' };
  }

  let identity;
  try {
    identity = await identityProvider.verifyOtp({
      phone: normalizedPhone,
      code,
      challengeId
    });
  } catch {
    return { success: false, statusCode: 503, reason: 'identity_provider_unavailable' };
  }

  if (!identity || identity.verified !== true ||
      typeof identity.merchantId !== 'string' ||
      !identity.merchantId.trim() || identity.merchantId.length > 160 ||
      identity.phone !== normalizedPhone) {
    return { success: false, statusCode: 401, reason: 'identity_verification_failed' };
  }

  try {
    const session = createMerchantSession({
      principalId: identity.merchantId,
      ...(sessionOptions || {})
    });
    return {
      success: true,
      statusCode: 200,
      cookie: session.cookie,
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt
    };
  } catch {
    return { success: false, statusCode: 503, reason: 'session_issuer_unavailable' };
  }
}
