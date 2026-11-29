import assert from 'node:assert/strict';
import { evaluateAiQuota, DEFAULT_AI_QUOTA_LIMITS } from '../server/ai-gateway/quota-policy.mjs';

const base = {
  principalId: 'merchant-verified-123',
  model: 'qwen-plus',
  maxTokens: 500,
  usage: { requests: 0, tokens: 0 }
};
assert.equal(evaluateAiQuota(base).allowed, true);
assert.equal(evaluateAiQuota({ ...base, principalId: '' }).reason, 'verified_principal_required');
assert.equal(evaluateAiQuota({ ...base, principalId: 123 }).reason, 'verified_principal_required');
assert.equal(evaluateAiQuota({ ...base, usage: null }).reason, 'trusted_usage_record_required');
assert.equal(evaluateAiQuota({ ...base, usage: { requests: -1, tokens: 0 } }).reason, 'trusted_usage_record_required');
assert.equal(evaluateAiQuota({ ...base, model: 'unknown-model' }).reason, 'model_not_allowed');
assert.equal(evaluateAiQuota({ ...base, maxTokens: 1001 }).reason, 'request_token_limit_exceeded');
assert.equal(evaluateAiQuota({ ...base, maxTokens: 0 }).reason, 'request_token_limit_exceeded');
assert.equal(evaluateAiQuota({ ...base, usage: { requests: 20, tokens: 0 } }).reason, 'daily_request_quota_exceeded');
assert.equal(evaluateAiQuota({ ...base, maxTokens: 1000, usage: { requests: 0, tokens: 11501 } }).reason, 'daily_token_quota_exceeded');
assert.equal(evaluateAiQuota({ ...base, usage: { requests: 0, tokens: 11500 } }).allowed, true);\nassert.equal(evaluateAiQuota({ ...base, usage: { requests: 0, tokens: 11501 } }).reason, 'daily_token_quota_exceeded');
assert.deepEqual(DEFAULT_AI_QUOTA_LIMITS.allowedModels, ['qwen-plus', 'qwen-turbo', 'qwen-max']);
assert.equal(evaluateAiQuota({ ...base, limits: undefined }).allowed, true);
assert.equal(evaluateAiQuota({ ...base, limits: { allowedModels: [], dailyRequests: 0, dailyTokens: 0, maxTokensPerRequest: 0 } }).reason, 'invalid_quota_policy');
console.log('AI quota policy tests passed');
