import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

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

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    const error = new Error('Content-Type must be application/json');
    error.statusCode = 415;
    throw error;
  }
  const declaredLength = Number(req.headers['content-length']);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    const error = new Error('Request body too large');
    error.statusCode = 413;
    throw error;
  }
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > MAX_BODY_BYTES) throw new Error('Request body too large');
  }
  try { return JSON.parse(raw || '{}'); }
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

export function startAiGateway({ port = Number(process.env.PORT) || 9000, host = process.env.AI_GATEWAY_HOST || '127.0.0.1' } = {}) {
  const server = createServer(async (req, res) => {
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
      if (route === 'merchant-script') {
        const messages = createMerchantScriptMessages(body.brief || {});
        const result = await callBailianChat({ messages, model: body.model || 'qwen3.7-plus', maxTokens: 1000 });
        const script = parseMerchantScriptResponse(result.content);
        return sendJson(res, 200, { success: true, model: result.model, script });
      }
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
