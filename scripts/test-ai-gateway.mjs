import assert from 'node:assert/strict';
import { callBailianChat, createChatPayload, isRateLimited } from '../server/ai-gateway/server.mjs';

const messages = [{ role: 'user', content: '写一句咖啡店宣传语' }];
const payload = createChatPayload({ model: 'qwen-plus', messages });
assert.equal(payload.model, 'qwen-plus');
assert.equal(payload.messages[0].role, 'user');
assert.equal(payload.max_tokens, 1000);
assert.equal(payload.stream, false);

assert.throws(() => createChatPayload({ messages: [] }), /between 1 and 30/);
assert.throws(() => createChatPayload({ model: 'unknown', messages }), /Unsupported model/);
assert.throws(() => createChatPayload({ messages: [{ role: 'system', content: '' }] }), /empty or too long/);
assert.equal(createChatPayload({ messages, maxTokens: 5000 }).max_tokens, 1000);
assert.equal(createChatPayload({ messages, maxTokens: 64 }).max_tokens, 64);

await assert.rejects(callBailianChat({ messages, env: {} }), /DASHSCOPE_API_KEY is missing/);

let captured;
const result = await callBailianChat({
  messages,
  env: {
    DASHSCOPE_API_KEY: 'test-only-key',
    BAILIAN_BASE_URL: 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'
  },
  fetchImpl: async (url, options) => {
    captured = { url, options };
    return { ok: true, json: async () => ({ model: 'qwen-plus', choices: [{ message: { content: '你好，欢迎光临！' } }] }) };
  }
});
assert.equal(result.content, '你好，欢迎光临！');
assert.equal(captured.options.headers.Authorization, 'Bearer test-only-key');
assert.equal(captured.url, 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions');
assert.equal(JSON.parse(captured.options.body).max_tokens, 1000);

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
  /Bailian upstream request failed \\(401\\)/
);

const rateKey = 'gateway-test-client-unique';
for (let i = 0; i < 10; i += 1) assert.equal(isRateLimited(rateKey, 1_000), false);
assert.equal(isRateLimited(rateKey, 1_000), true);
assert.equal(isRateLimited(rateKey, 61_000), false);

console.log('AI gateway tests passed');
