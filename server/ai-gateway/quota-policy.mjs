const DEFAULT_LIMITS = Object.freeze({
  dailyRequests: 20,
  dailyTokens: 12000,
  maxTokensPerRequest: 1000,
  allowedModels: Object.freeze(['qwen-plus', 'qwen-turbo', 'qwen-max'])
});

function deny(reason) {
  return { allowed: false, reason };
}

/**
 * Pure fail-closed policy. principalId must come from a verified server-side
 * session, never from a request body, query parameter, or browser-supplied ID.
 * Usage counters must come from a trusted quota store.
 */
export function evaluateAiQuota({
  principalId,
  model,
  maxTokens,
  usage,
  limits = DEFAULT_LIMITS
} = {}) {
  if (typeof principalId !== 'string' || !principalId.trim()) {
    return deny('verified_principal_required');
  }
  if (!limits || !Array.isArray(limits.allowedModels) ||
      !Number.isInteger(limits.dailyRequests) || limits.dailyRequests < 1 ||
      !Number.isInteger(limits.dailyTokens) || limits.dailyTokens < 1 ||
      !Number.isInteger(limits.maxTokensPerRequest) || limits.maxTokensPerRequest < 1) {
    return deny('invalid_quota_policy');
  }
  if (!limits.allowedModels.includes(model)) return deny('model_not_allowed');
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > limits.maxTokensPerRequest) {
    return deny('request_token_limit_exceeded');
  }
  if (!usage || !Number.isInteger(usage.requests) || usage.requests < 0 ||
      !Number.isInteger(usage.tokens) || usage.tokens < 0) {
    return deny('trusted_usage_record_required');
  }
  if (usage.requests >= limits.dailyRequests) return deny('daily_request_quota_exceeded');
  if (usage.tokens + maxTokens > limits.dailyTokens) return deny('daily_token_quota_exceeded');
  return {
    allowed: true,
    principalId: principalId.trim(),
    model,
    reservedRequests: 1,
    reservedTokens: maxTokens
  };
}

export { DEFAULT_LIMITS as DEFAULT_AI_QUOTA_LIMITS };
