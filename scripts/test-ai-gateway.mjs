import assert from 'node:assert/strict';
import { callDashScopeChat, createChatPayload } from '../server/ai-gateway/server.mjs';

const payload = createChatPayload({
  model: 'qwen-plus',
  messages: [{ role: 'user', content: '写一句咖啡店宣传语' }]
});
assert.equal(payload.model, 'qwen-plus');
assert.equal(payload.input.messages[0].role, 'user');
assert.equal(payload.parameters.result_format, 'message');

assert.throws(() => createChatPayload({ messages: [] }), /between 1 and 30/);
assert.throws(() => createChatPayload({ model: 'unknown', messages: [{ role: 'user', content: 'hi' }] }), /Unsupported model/);
assert.throws(() => createChatPayload({ messages: [{ role: 'system', content: '' }] }), /empty or too long/);

await assert.rejects(
  callDashScopeChat({ messages: [{ role: 'user', content: 'hi' }], env: {} }),
  /DASHSCOPE_API_KEY is missing/
);

let captured;
const result = await callDashScopeChat({
  messages: [{ role: 'user', content: 'hi' }],
  env: { DASHSCOPE_API_KEY: 'test-only-key' },
  fetchImpl: async (url, options) => {
    captured = { url, options };
    return {
      ok: true,
      json: async () => ({ output: { choices: [{ message: { content: '你好，欢迎光临！', model: 'qwen-plus' } }] } })
    };
  }
});
assert.equal(result.content, '你好，欢迎光临！');
assert.equal(captured.options.headers.Authorization, 'Bearer test-only-key');
assert.match(captured.url, /dashscope\.aliyuncs\.com/);

await assert.rejects(
  callDashScopeChat({
    messages: [{ role: 'user', content: 'hi' }],
    env: { DASHSCOPE_API_KEY: 'test-only-key' },
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ message: 'Unauthorized' }) })
  }),
  /Unauthorized/
);

console.log('AI gateway tests passed');
