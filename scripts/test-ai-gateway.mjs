import assert from 'node:assert/strict';
import { callBailianChat, createChatPayload, isRateLimited, readJson, startAiGateway } from '../server/ai-gateway/server.mjs';

const messages = [{ role: 'user', content: '写一句咖啡店宣传语' }];

const makeRequest = (chunks, headers = { 'content-type': 'application/json' }, resume = () => {}) => ({
  headers, resume,
  async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk; }
});
assert.deepEqual(await readJson(makeRequest([Buffer.from('{"ok":'), Buffer.from('true}') ])), { ok: true });
await assert.rejects(readJson(makeRequest([Buffer.from([0xc3, 0x28])])), (error) => error.statusCode === 400 && /UTF-8/.test(error.message));
await assert.rejects(readJson(makeRequest([Buffer.from('{}')], { 'content-type': 'application/json', 'content-length': 'not-a-number' })), (error) => error.statusCode === 400);
let declaredBodyResumed = false;
await assert.rejects(
  readJson(makeRequest([], { 'content-type': 'application/json', 'content-length': String(70 * 1024) }, () => { declaredBodyResumed = true; })),
  (error) => error.statusCode === 413
);
assert.equal(declaredBodyResumed, true);
let oversizedStreamDrained = false;
const oversizedStream = {
  headers: { 'content-type': 'application/json' },
  async *[Symbol.asyncIterator]() {
    yield Buffer.alloc(40 * 1024, 0x61);
    yield Buffer.alloc(30 * 1024, 0x62);
    oversizedStreamDrained = true;
  }
};
await assert.rejects(readJson(oversizedStream), (error) => error.statusCode === 413);
assert.equal(oversizedStreamDrained, true, 'stream reader must drain remaining chunks after crossing the limit');
const payload = createChatPayload({ messages });
assert.equal(payload.model, 'qwen3.7-plus');
assert.equal(createChatPayload({ model: 'qwen4-max', messages }).model, 'qwen4-max');
assert.throws(() => createChatPayload({ model: 'qwen-plus', messages }), /Unsupported model/);
assert.equal(payload.messages[0].role, 'user');
assert.equal(payload.max_tokens, 1000);
assert.equal(payload.stream, false);
assert.throws(() => createChatPayload({ model: 'qwen3.8-flash', messages }), /Unsupported model/);

assert.throws(() => createChatPayload({ messages: [] }), /between 1 and 30/);
assert.throws(() => createChatPayload({ model: 'unknown', messages }), /Unsupported model/);
assert.throws(() => createChatPayload({ messages: [{ role: 'system', content: '' }] }), /empty or too long/);
assert.equal(createChatPayload({ messages, maxTokens: 5000 }).max_tokens, 1000);
assert.equal(createChatPayload({ messages, maxTokens: 64 }).max_tokens, 64);

await assert.rejects(callBailianChat({ messages, env: {} }), /DASHSCOPE_API_KEY is missing/);
await assert.rejects(callBailianChat({ messages, env: { DASHSCOPE_API_KEY: 'test-only-key' }, fetchImpl: async () => { throw new Error('fetch should not run without an explicit workspace endpoint'); } }), /BAILIAN_BASE_URL must be explicitly configured/);

let captured;
const result = await callBailianChat({
  messages,
  env: {
    DASHSCOPE_API_KEY: 'test-only-key',
    BAILIAN_BASE_URL: 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'
  },
  fetchImpl: async (url, options) => {
    captured = { url, options };
    return { ok: true, json: async () => ({ model: 'qwen3.7-plus', usage: { prompt_tokens: 21, completion_tokens: 13, total_tokens: 34 }, choices: [{ message: { content: '你好，欢迎光临！' } }] }) };
  }
});
assert.equal(result.content, '你好，欢迎光临！');
assert.deepEqual(result.usage, { promptTokens: 21, completionTokens: 13, totalTokens: 34 });
assert.equal(captured.options.headers.Authorization, 'Bearer test-only-key');
assert.equal(captured.url, 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions');
assert.equal(JSON.parse(captured.options.body).max_tokens, 1000);
assert.equal(JSON.parse(captured.options.body).model, 'qwen3.7-plus');

const missingUsage = await callBailianChat({
  messages,
  env: {
    DASHSCOPE_API_KEY: 'test-only-key',
    BAILIAN_BASE_URL: 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'
  },
  fetchImpl: async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: 'usage missing' } }], usage: { total_tokens: '34' } })
  })
});
assert.equal(missingUsage.usage, null, 'malformed provider usage must not be treated as billable token accounting');


await assert.rejects(
  callBailianChat({
    messages,
    env: { DASHSCOPE_API_KEY: 'test-only-key', BAILIAN_BASE_URL: 'http://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1' },
    fetchImpl: async () => { throw new Error('fetch should not run'); }
  }),
  /HTTPS Alibaba Cloud/
);
await assert.rejects(
  callBailianChat({
    messages,
    env: { DASHSCOPE_API_KEY: 'test-only-key', BAILIAN_BASE_URL: 'https://attacker.example/compatible-mode/v1' },
    fetchImpl: async () => { throw new Error('fetch should not run'); }
  }),
  /HTTPS Alibaba Cloud/
);
await assert.rejects(
  callBailianChat({
    messages,
    env: { DASHSCOPE_API_KEY: 'test-only-key', BAILIAN_BASE_URL: 'https://evil.aliyuncs.com/compatible-mode/v1' },
    fetchImpl: async () => { throw new Error('fetch should not run'); }
  }),
  /HTTPS Alibaba Cloud/
);
await assert.rejects(
  callBailianChat({
    messages,
    env: {
      DASHSCOPE_API_KEY: 'test-only-key',
      BAILIAN_BASE_URL: 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'
    },
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ message: 'secret upstream detail' }) })
  }),
  /Bailian upstream request failed/
);

const rateKey = 'gateway-test-client-unique';
for (let i = 0; i < 10; i += 1) assert.equal(isRateLimited(rateKey, 1_000), false);
assert.equal(isRateLimited(rateKey, 1_000), true);
assert.equal(isRateLimited(rateKey, 61_000), false);

const previousToken = process.env.AI_GATEWAY_ACCESS_TOKEN;
const previousKey = process.env.DASHSCOPE_API_KEY;
const previousEnabled = process.env.AI_GATEWAY_ENABLED;
delete process.env.DASHSCOPE_API_KEY;
delete process.env.AI_GATEWAY_ENABLED;
process.env.AI_GATEWAY_ACCESS_TOKEN = 'test-access-token-which-is-at-least-32-bytes';
const httpServer = startAiGateway({ port: 0, host: '127.0.0.1' });
await new Promise((resolve) => httpServer.once('listening', resolve));
const address = httpServer.address();
const endpoint = `http://127.0.0.1:${address.port}/api/ai/chat`;
try {
  const disabled = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages })
  });
  assert.equal(disabled.status, 503);
  assert.match((await disabled.json()).error, /disabled/i);

  const merchantLoginUnavailable = await fetch(endpoint.replace('/api/ai/chat', '/api/merchant/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1' },
    body: JSON.stringify({ phone: '13800138000', code: '123456', challengeId: 'challenge_test_123456789' })
  });
  assert.equal(merchantLoginUnavailable.status, 503);
  assert.match((await merchantLoginUnavailable.json()).error, /identity, durable session, and atomic rate-limit services/i);
  assert.equal(merchantLoginUnavailable.headers.get('cache-control'), 'no-store');

  const merchantLogoutUnavailable = await fetch(endpoint.replace('/api/ai/chat', '/api/merchant/logout'), {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1' }
  });
  assert.equal(merchantLogoutUnavailable.status, 503);

  process.env.AI_GATEWAY_ENABLED = 'true';
  const unauthorized = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
  assert.equal(unauthorized.status, 401);

  process.env.AI_GATEWAY_ACCESS_TOKEN = 'too-short';
  const shortToken = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer too-short', 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages })
  });
  assert.equal(shortToken.status, 401);
  process.env.AI_GATEWAY_ACCESS_TOKEN = 'test-access-token-which-is-at-least-32-bytes';

  const wrongType = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'text/plain' },
    body: '{}'
  });
  assert.equal(wrongType.status, 415);

  const malformed = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: '{invalid'
  });
  assert.equal(malformed.status, 400);

  const merchantRouteClosed = await fetch(endpoint.replace('/chat', '/merchant-script'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ brief: { name: '测试商家', industry: '餐饮' } })
  });
  assert.equal(merchantRouteClosed.status, 503);
  assert.match((await merchantRouteClosed.json()).error, /verified merchant sessions and persistent quota/i);

  const missingProviderKey = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages })
  });
  assert.equal(missingProviderKey.status, 503);

  const oversized = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ padding: 'x'.repeat(70 * 1024) })
  });
  assert.equal(oversized.status, 413);
  assert.equal(oversized.headers.get('x-content-type-options'), 'nosniff');
} finally {
  await new Promise((resolve, reject) => httpServer.close((error) => error ? reject(error) : resolve()));
  if (previousToken === undefined) delete process.env.AI_GATEWAY_ACCESS_TOKEN;
  else process.env.AI_GATEWAY_ACCESS_TOKEN = previousToken;
  if (previousEnabled === undefined) delete process.env.AI_GATEWAY_ENABLED;
  else process.env.AI_GATEWAY_ENABLED = previousEnabled;
  if (previousKey === undefined) delete process.env.DASHSCOPE_API_KEY;
  else process.env.DASHSCOPE_API_KEY = previousKey;
}

console.log('AI gateway tests passed');
