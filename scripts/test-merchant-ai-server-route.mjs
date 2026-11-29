import assert from 'node:assert/strict';
import { startAiGateway } from '../server/ai-gateway/server.mjs';

const server = startAiGateway({
  port: 0,
  host: '127.0.0.1',
  merchantAiDependencies: { allowedOrigin: 'https://studio.example.com' }
});

try {
  await new Promise((resolve, reject) => {
    if (server.listening) return resolve();
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const response = await fetch(`${base}/api/merchant/ai/chat`, {
    method: 'POST',
    headers: {
      Origin: 'https://studio.example.com',
      'Sec-Fetch-Site': 'same-origin',
      'Content-Type': 'application/json',
      'X-CSRF-Token': 'x'.repeat(43)
    },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] })
  });
  assert.equal(response.status, 503, 'route must be registered but fail closed without auth/session/quota/provider dependencies');
  assert.deepEqual(await response.json(), { success: false, error: 'merchant_ai_unavailable' });

  const crossOrigin = await fetch(`${base}/api/merchant/ai/chat`, {
    method: 'POST',
    headers: {
      Origin: 'https://attacker.example',
      'Sec-Fetch-Site': 'cross-site',
      'Content-Type': 'application/json'
    },
    body: '{}'
  });
  assert.equal(crossOrigin.status, 403);
  assert.deepEqual(await crossOrigin.json(), { success: false, error: 'cross_origin_request_rejected' });

  const wrongMethod = await fetch(`${base}/api/merchant/ai/chat`, {
    method: 'GET',
    headers: { Origin: 'https://studio.example.com', 'Sec-Fetch-Site': 'same-origin' }
  });
  assert.equal(wrongMethod.status, 404);
  console.log('Merchant AI server route integration tests passed');
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
