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
process.env.AI_GATEWAY_ENABLED = 'true';
process.env.AI_GATEWAY_ACCESS_TOKEN = 'test-ai-endpoint-access-token-32-bytes';
process.env.DASHSCOPE_API_KEY = 'test-provider-key';
process.env.BAILIAN_BASE_URL = 'https://workspace.cn-beijing.maas.aliyuncs.com/compatible-mode/v1';
let upstreamCalls = 0;
globalThis.fetch = async () => {
  upstreamCalls += 1;
  throw new Error('merchant route must not call provider before production auth and quota are wired');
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
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /verified merchant sessions and persistent quota/i);
  assert.equal(upstreamCalls, 0, 'closed merchant route must never invoke provider');

  const invalidBrief = await nativeFetch(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AI_GATEWAY_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ brief: { industry: '咖啡店' } })
  });
  assert.equal(invalidBrief.status, 503);
  assert.equal(upstreamCalls, 0);
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  for (const key of ['AI_GATEWAY_ENABLED', 'AI_GATEWAY_ACCESS_TOKEN', 'DASHSCOPE_API_KEY', 'BAILIAN_BASE_URL']) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
  globalThis.fetch = previous.fetch;
}
console.log('Merchant AI endpoint fail-closed tests passed');
