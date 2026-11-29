import assert from 'node:assert/strict';
import { startAiGateway } from '../server/ai-gateway/server.mjs';

const nativeFetch = globalThis.fetch;
const previous = {
  enabled: process.env.AI_GATEWAY_ENABLED,
  token: process.env.AI_GATEWAY_ACCESS_TOKEN,
  key: process.env.DASHSCOPE_API_KEY,
  base: process.env.BAILIAN_BASE_URL,
  fetch: globalThis.fetch
};
const validScript = {
  title: '昆明咖啡小店',
  hook: '想找个地方慢下来吗？',
  narration: '来店里喝杯手冲咖啡，享受片刻安静。',
  cta: '欢迎到店体验',
  shots: [
    { visual: '拍摄门店外观', caption: '发现附近的咖啡小店', durationSeconds: 5 },
    { visual: '拍摄手冲制作', caption: '一杯手冲，慢慢享受', durationSeconds: 8 },
    { visual: '拍摄店内环境', caption: '给自己一点放松时间', durationSeconds: 7 }
  ]
};
process.env.AI_GATEWAY_ENABLED = 'true';
process.env.AI_GATEWAY_ACCESS_TOKEN = 'test-ai-endpoint-access-token-32-bytes';
process.env.DASHSCOPE_API_KEY = 'test-provider-key';
process.env.BAILIAN_BASE_URL = 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1';
let upstreamCalls = 0;
let upstreamContent = JSON.stringify(validScript);
globalThis.fetch = async (url, options) => {
  upstreamCalls += 1;
  assert.match(url, /chat\/completions$/);
  assert.equal(options.headers.Authorization, 'Bearer test-provider-key');
  const request = JSON.parse(options.body);
  assert.equal(request.messages[0].role, 'system');
  assert.match(request.messages[1].content, /昆明咖啡小店/);
  assert.equal(request.model, 'qwen3.7-plus');
  return { ok: true, json: async () => ({ model: 'qwen3.7-plus', choices: [{ message: { content: upstreamContent } }] }) };
};
const server = startAiGateway({ port: 0, host: '127.0.0.1' });
await new Promise((resolve) => server.once('listening', resolve));
const endpoint = `http://127.0.0.1:${server.address().port}/api/ai/merchant-script`;
try {
  const response = await nativeFetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ brief: { name: '昆明咖啡小店', industry: '咖啡店', location: '昆明', sellingPoints: '手冲咖啡' } })
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.success, true);
  assert.equal(data.model, 'qwen3.7-plus');
  assert.deepEqual(data.script, validScript);
  assert.equal(upstreamCalls, 1);

  const invalidBrief = await nativeFetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ brief: { industry: '咖啡店' } })
  });
  assert.equal(invalidBrief.status, 400);
  assert.equal(upstreamCalls, 1);

  const malformedBrief = await nativeFetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ brief: { name: { unexpected: true }, industry: '咖啡店' } })
  });
  assert.equal(malformedBrief.status, 400);
  assert.equal(upstreamCalls, 1);

  upstreamContent = 'not-json';
  const invalidModelOutput = await nativeFetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ brief: { name: '昆明咖啡小店', industry: '咖啡店' } })
  });
  assert.equal(invalidModelOutput.status, 502);
  assert.equal((await invalidModelOutput.json()).error, 'AI provider request failed');
  assert.equal(upstreamCalls, 2);
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  process.env.AI_GATEWAY_ENABLED = previous.enabled ?? '';
  process.env.AI_GATEWAY_ACCESS_TOKEN = previous.token ?? '';
  process.env.DASHSCOPE_API_KEY = previous.key ?? '';
  process.env.BAILIAN_BASE_URL = previous.base ?? '';
  globalThis.fetch = previous.fetch;
}
console.log('Merchant AI endpoint tests passed');
