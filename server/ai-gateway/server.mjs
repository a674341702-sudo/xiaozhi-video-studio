import { createServer } from 'node:http';

const MAX_BODY_BYTES = 64 * 1024;
const UPSTREAM_URL = 'https://dashscope.aliyuncs.com/api/v1/services/aigc/text-generation/generation';

export function createChatPayload({ messages, model = 'qwen-plus' }) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 30) {
    throw new Error('messages must contain between 1 and 30 items');
  }
  const normalized = messages.map((item) => {
    if (!item || !['system', 'user', 'assistant'].includes(item.role) || typeof item.content !== 'string') {
      throw new Error('Each message needs a supported role and string content');
    }
    if (!item.content.trim() || item.content.length > 12000) {
      throw new Error('Message content is empty or too long');
    }
    return { role: item.role, content: item.content };
  });
  if (!['qwen-plus', 'qwen-turbo', 'qwen-max'].includes(model)) {
    throw new Error('Unsupported model');
  }
  return { model, input: { messages: normalized }, parameters: { result_format: 'message' } };
}

export async function callDashScopeChat({ messages, model, env = process.env, fetchImpl = fetch }) {
  const apiKey = env.DASHSCOPE_API_KEY;
  if (!apiKey) throw new Error('AI gateway is not configured: DASHSCOPE_API_KEY is missing');
  const payload = createChatPayload({ messages, model });
  const response = await fetchImpl(UPSTREAM_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data?.message === 'string' ? data.message : `Upstream request failed (${response.status})`;
    throw new Error(message);
  }
  const content = data?.output?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('AI provider returned an empty response');
  return { content, model: data?.output?.choices?.[0]?.message?.model || model };
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > MAX_BODY_BYTES) throw new Error('Request body too large');
  }
  return JSON.parse(raw || '{}');
}

export function startAiGateway({ port = Number(process.env.PORT) || 9000 } = {}) {
  const server = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/api/ai/health') {
      return sendJson(res, 200, { success: true, provider: 'aliyun-bailian', configured: Boolean(process.env.DASHSCOPE_API_KEY) });
    }
    if (req.method !== 'POST' || req.url !== '/api/ai/chat') {
      return sendJson(res, 404, { success: false, error: 'Not found' });
    }
    try {
      const body = await readJson(req);
      const result = await callDashScopeChat(body);
      return sendJson(res, 200, { success: true, ...result });
    } catch (error) {
      const status = /too large/i.test(error.message) ? 413
        : /missing|not configured/i.test(error.message) ? 503
        : /messages|message content|unsupported model/i.test(error.message) ? 400 : 502;
      return sendJson(res, status, { success: false, error: error.message || 'AI request failed' });
    }
  });
  return server.listen(port);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  startAiGateway();
}
