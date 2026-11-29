/** Validate every external service required before exposing merchant auth routes. */
export function validateMerchantAuthDependencies(dependencies) {
  const errors = [];
  if (!dependencies || typeof dependencies !== 'object') return { ready: false, errors: ['dependencies_missing'] };
  const { allowedOrigin, identityProvider, rateLimitStore, rateLimitSecret, sessionStore, sessionOptions } = dependencies;
  let origin;
  try { origin = new URL(allowedOrigin); } catch { origin = null; }
  if (!origin || origin.protocol !== 'https:' || origin.origin !== allowedOrigin) errors.push('https_allowed_origin_required');
  if (!identityProvider || typeof identityProvider.verifyOtp !== 'function') errors.push('identity_provider_verify_otp_required');
  if (!rateLimitStore || typeof rateLimitStore.consumeAttemptAtomic !== 'function') errors.push('atomic_rate_limit_store_required');
  if (typeof rateLimitSecret !== 'string' || Buffer.byteLength(rateLimitSecret) < 32) errors.push('rate_limit_secret_min_32_bytes_required');
  if (!sessionStore || typeof sessionStore.isRevoked !== 'function' || typeof sessionStore.revoke !== 'function') errors.push('durable_session_store_required');
  if (!sessionOptions || typeof sessionOptions.secret !== 'string' || Buffer.byteLength(sessionOptions.secret) < 32) errors.push('session_signing_secret_min_32_bytes_required');
  if (sessionOptions?.keyId !== undefined && (typeof sessionOptions.keyId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(sessionOptions.keyId))) errors.push('session_key_id_invalid');
  if (sessionOptions?.issuer !== undefined && (typeof sessionOptions.issuer !== 'string' || !sessionOptions.issuer.trim() || sessionOptions.issuer.length > 160)) errors.push('session_issuer_invalid');
  if (sessionOptions?.audience !== undefined && (typeof sessionOptions.audience !== 'string' || !sessionOptions.audience.trim() || sessionOptions.audience.length > 160)) errors.push('session_audience_invalid');
  if (sessionOptions?.ttlSeconds !== undefined && (!Number.isInteger(sessionOptions.ttlSeconds) || sessionOptions.ttlSeconds < 60 || sessionOptions.ttlSeconds > 86400)) errors.push('session_ttl_out_of_range');
  return { ready: errors.length === 0, errors };
}
