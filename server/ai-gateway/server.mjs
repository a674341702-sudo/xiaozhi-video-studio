import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { handleMerchantAuthHttpRequest } from './merchant-auth-http-adapter.mjs';
import { validateMerchantAuthDependencies } from './merchant-auth-config.mjs';
import { handleMerchantAiHttpRequest } from './merchant-ai-http-adapter.mjs';

const MAX_BODY_BYTES = 64 * 1024;
const DEFAULT_MODELS = ['qwen3.7-plus', 'qwen4-max'];
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 10;
const MAX_RATE_BUCKETS = 5000;
const requestBuckets = new Map();

export function createChatPayload({ messages, model = 'qwen3.7-plus', maxTokens = 1000, env = process.env }) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 30) throw new Error('messages must contain between 1 and 30 items');
  const normalized = messages.map((item) => {
    if (!item || !['system', 'user', 'assistant'].includes(item.role) || typeof item.content !== 'string') throw new Error('Each message needs a supported role and string content');
    if (!item.content.trim() || item.content.length > 12000) throw new Error('Message content is empty or too long');
    return { role: item.role, content: item.content };
  });
  const allowedModels = (env.BAILIAN_ALLOWED_MODELS || DEFAULT_MODELS.join(',')).split(',').map((value) => value.trim()).filter(Boolean);
  if (!allowedModels.includes(model)) throw new Error('Unsupported model');
  const boundedMaxTokens = Number.isInteger(maxTokens) ? Math.min(Math.max(maxTokens, 1), 1000) : 1000;
  return { model, messages: normalized, max_tokens: boundedMaxTokens, stream: false };
}

function getValidatedBaseUrl(rawValue) {
  if (typeof rawValue !== 'string' || !rawValue.trim()) throw new Error('BAILIAN_BASE_URL must be explicitly configured for the selected workspace and region');
  let baseUrl = rawValue.trim();
  while (baseUrl.endsWith('/')) baseUrl = baseUrl.slice(0, -1);
  let parsed;
  try { parsed = new URL(baseUrl); } catch { throw new Error('BAILIAN_BASE_URL must be a valid HTTPS URL'); }
  const allowedHost = parsed.hostname.endsWith('.maas.aliyuncs.com');
  if (parsed.protocol !== 'https:' || !allowedHost || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/compatible-mode/v1' || parsed.port) {
    throw new Error('BAILIAN_BASE_URL must be an HTTPS Alibaba Cloud workspace-specific OpenAI-compatible v1 base URL');
  }
  return baseUrl;
}

export async function callBailianChat({ messages, model, maxTokens, env = process.env, fetchImpl = fetch }) {
  const apiKey = env.DASHSCOPE_API_KEY;
  if (!apiKey) throw new Error('AI gateway is not configured: DASHSCOPE_API_KEY is missing');
  const baseUrl = getValidatedBaseUrl(env.BAILIAN_BASE_URL);
  const payload = createChatPayload({ messages, model, maxTokens, env });
  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Bailian upstream request failed (${response.status})`);
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('AI provider returned an empty response');
  const rawUsage = data?.usage;
  const usage = rawUsage &&
    Number.isSafeInteger(rawUsage.prompt_tokens) && rawUsage.prompt_tokens >= 0 &&
    Number.isSafeInteger(rawUsage.completion_tokens) && rawUsage.completion_tokens >= 0 &&
    Number.isSafeInteger(rawUsage.total_tokens) && rawUsage.total_tokens >= 0
    ? {
        promptTokens: rawUsage.prompt_tokens,
        completionTokens: rawUsage.completion_tokens,
        totalTokens: rawUsage.total_tokens
      }
    : null;
  return { content, model: data?.model || model, usage };
}

/**
 * Extract the billable usage returned by callBailianChat.
 * Missing or malformed provider usage must remain unknown; never settle it as zero.
 */
export function getBailianActualTokens(providerResult) {
  const totalTokens = providerResult?.usage?.totalTokens;
  if (!Number.isSafeInteger(totalTokens) || totalTokens < 0) {
    throw new Error('Bailian token usage is unavailable or invalid');
  }
  return totalTokens;
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  res.end(JSON.stringify(body));
}

export async function readJson(req) {
  const contentType = String(req.headers?.['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    const error = new Error('Content-Type must be application/json');
    error.statusCode = 415;
    throw error;
  }
  const rawLength = req.headers?.['content-length'];
  if (rawLength !== undefined) {
    if (!/^\d+$/.test(String(rawLength))) {
      const error = new Error('Content-Length must be a valid non-negative integer');
      error.statusCode = 400;
      throw error;
    }
    if (Number(rawLength) > MAX_BODY_BYTES) {
      if (typeof req.resume === 'function') req.resume();
      const error = new Error('Request body too large');
      error.statusCode = 413;
      throw error;
    }
  }
  const chunks = [];
  let bytes = 0;
  let tooLarge = false;
  try {
    for await (const chunk of req) {
      if (tooLarge) continue;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        continue;
      }
      chunks.push(buffer);
    }
  } catch {
    const error = new Error('Request body could not be read');
    error.statusCode = 400;
    throw error;
  }
  if (tooLarge) {
    const error = new Error('Request body too large');
    error.statusCode = 413;
    throw error;
  }
  let decoded;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    const error = new Error('Request body must contain valid UTF-8');
    error.statusCode = 400;
    throw error;
  }
  try { return JSON.parse(decoded || '{}'); }
  catch {
    const error = new Error('Request body must be valid JSON');
    error.statusCode = 400;
    throw error;
  }
}

export function isRateLimited(key, now = Date.now()) {
  const current = requestBuckets.get(key);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
    if (requestBuckets.size >= MAX_RATE_BUCKETS) {
      for (const [bucketKey, bucket] of requestBuckets) if (now - bucket.startedAt >= RATE_WINDOW_MS) requestBuckets.delete(bucketKey);
      if (requestBuckets.size >= MAX_RATE_BUCKETS) return true;
    }
    requestBuckets.set(key, { startedAt: now, count: 1 });
    return false;
  }
  current.count += 1;
  return current.count > RATE_LIMIT;
}

export function startAiGateway({ port = Number(process.env.PORT) || 9000, host = process.env.AI_GATEWAY_HOST || '127.0.0.1', merchantAuthDependencies = null, merchantAiDependencies = null } = {}) {
  const merchantAuthReady = validateMerchantAuthDependencies(merchantAuthDependencies).ready;
  const server = createServer(async (req, res) => {
    if (req.url === '/api/merchant/ai/chat') {
      try {
        const result = await handleMerchantAiHttpRequest(req, merchantAiDependencies || {});
        res.writeHead(result.statusCode, result.headers);
        return res.end(JSON.stringify(result.body));
      } catch {
        return sendJson(res, 503, { success: false, error: 'merchant_ai_temporarily_unavailable' });
      }
    }
    if (req.url === '/api/merchant/login' || req.url === '/api/merchant/logout') {
      if (!merchantAuthReady) {
        return sendJson(res, 503, { success: false, error: 'Merchant authentication is unavailable until identity, durable session, and atomic rate-limit services are configured' });
      }
      try {
        const result = await handleMerchantAuthHttpRequest(req, merchantAuthDependencies);
        res.writeHead(result.statusCode, result.headers);
        return res.end(JSON.stringify(result.body));
      } catch {
        return sendJson(res, 503, { success: false, error: 'Merchant authentication is unavailable' });
      }
    }
    if (req.method === 'GET' && req.url === '/api/ai/health') {
      return sendJson(res, 200, { success: true, provider: 'aliyun-bailian', enabled: process.env.AI_GATEWAY_ENABLED === 'true', configured: Boolean(process.env.DASHSCOPE_API_KEY), protected: Boolean(process.env.AI_GATEWAY_ACCESS_TOKEN) });
    }
    const route = req.url === '/api/ai/chat' ? 'chat' : req.url === '/api/ai/merchant-script' ? 'merchant-script' : null;
    if (req.method !== 'POST' || !route) return sendJson(res, 404, { success: false, error: 'Not found' });
    if (process.env.AI_GATEWAY_ENABLED !== 'true') return sendJson(res, 503, { success: false, error: 'AI gateway is disabled' });
    if (route === 'merchant-script') return sendJson(res, 503, { success: false, error: 'Merchant AI is unavailable until verified merchant sessions and persistent quota enforcement are connected' });
    const accessToken = process.env.AI_GATEWAY_ACCESS_TOKEN;
    if (!accessToken) return sendJson(res, 503, { success: false, error: 'AI gateway access is not configured' });
    const suppliedToken = String(req.headers.authorization || '').startsWith('Bearer ')
      ? String(req.headers.authorization).slice(7)
      : '';
    const expected = Buffer.from(accessToken);
    const supplied = Buffer.from(suppliedToken);
    const tokenMatches = expected.length >= 32 && supplied.length === expected.length && timingSafeEqual(expected, supplied);
    if (!tokenMatches) return sendJson(res, 401, { success: false, error: 'Unauthorized' });
    const clientKey = req.socket.remoteAddress || 'unknown';
    if (isRateLimited(clientKey)) return sendJson(res, 429, { success: false, error: 'Too many requests; try again later' });
    try {
      const body = await readJson(req);
      const result = await callBailianChat(body);
      return sendJson(res, 200, { success: true, ...result });
    } catch (error) {
      const status = error.statusCode || (/too large/i.test(error.message) ? 413 : /DASHSCOPE_API_KEY is missing|not configured/i.test(error.message) ? 503 : /messages|message content|unsupported model|BAILIAN_BASE_URL|merchant name|merchant field|industry/i.test(error.message) ? 400 : 502);
      return sendJson(res, status, { success: false, error: status === 502 ? 'AI provider request failed' : error.message });
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.maxRequestsPerSocket = 100;
  return server.listen(port, host);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) startAiGateway();
