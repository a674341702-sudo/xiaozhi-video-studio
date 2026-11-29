import assert from 'node:assert/strict';
import { readMerchantAuthJsonBody } from '../server/ai-gateway/merchant-auth-http-adapter.mjs';

async function req(headers, chunks) {
  return { headers, async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk; } };
}
const ok = await readMerchantAuthJsonBody(await req(
  { 'content-type': 'application/json; charset=utf-8' },
  [Buffer.from('{"phone":"13800138000",'), Buffer.from('"code":"123456"}')]
));
assert.equal(ok.success, true);
assert.equal(ok.body.phone, '13800138000');
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'text/plain' }, ['{}']))).statusCode, 415);
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json', 'content-length': '9000' }, []))).statusCode, 413);
let oversizedBodyDrained = false;
const oversizedDeclared = {
  headers: { 'content-type': 'application/json', 'content-length': '9000' },
  resume() { oversizedBodyDrained = true; },
  async *[Symbol.asyncIterator]() { throw new Error('must not iterate oversized declared body'); }
};
assert.equal((await readMerchantAuthJsonBody(oversizedDeclared)).statusCode, 413);
assert.equal(oversizedBodyDrained, true, 'oversized declared bodies must be drained for keep-alive safety');
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json', 'content-length': 'bad' }, ['{}']))).statusCode, 400);
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['[' + 'x'.repeat(9000) + ']']))).statusCode, 413);
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['[]']))).error, 'json_object_required');
let streamedOversizeDrained = false;
const streamedOversized = {
  headers: { 'content-type': 'application/json' },
  resume() { throw new Error('stream iterator should drain the body itself'); },
  async *[Symbol.asyncIterator]() {
    yield '{}';
    yield ' ';
    yield 'more';
    streamedOversizeDrained = true;
  }
};
assert.equal((await readMerchantAuthJsonBody(streamedOversized, { maxBytes: 2 })).statusCode, 413);
assert.equal(streamedOversizeDrained, true, 'streamed oversized bodies must be consumed to iterator completion');
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['{bad']))).error, 'invalid_json');
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, [Buffer.from([0xc3, 0x28])]))).error, 'invalid_utf8');
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['"scalar"']))).error, 'json_object_required');
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['{}']), { maxBytes: 0 })).error, 'invalid_request');
const unreadableBody = { headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { yield '{"phone":'; throw new Error('socket reset'); } };
assert.equal((await readMerchantAuthJsonBody(unreadableBody)).error, 'request_body_unreadable');
const exactLimit = await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['{}']), { maxBytes: 2 });
assert.equal(exactLimit.success, true);
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['{}']), { maxBytes: 1 })).statusCode, 413);

console.log('Merchant auth HTTP body boundary tests passed');

import { randomBytes } from 'node:crypto';
import { handleMerchantAuthHttpRequest } from '../server/ai-gateway/merchant-auth-http-adapter.mjs';

const secret = randomBytes(32).toString('hex');
const rateSecret = randomBytes(32).toString('hex');
const revoked = new Set();
let otpProviderCalls = 0;
const deps = {
  allowedOrigin: 'https://studio.example.com',
  sessionOptions: { secret, ttlSeconds: 900 },
  sessionStore: { async isRevoked(id) { return revoked.has(id); }, async revoke(id) { revoked.add(id); } },
  rateLimitStore: { async consumeAttemptAtomic() { return { allowed: true }; } },
  rateLimitSecret: rateSecret,
  identityProvider: { async verifyOtp({ phone, consumeChallenge }) {
    otpProviderCalls += 1;
    assert.equal(consumeChallenge, true);
    return { verified: true, consumed: true, merchantId: 'merchant-http-test', phone };
  } }
};
function httpRequest({ method = 'POST', url, headers = {}, chunks = [], remoteAddress = '203.0.113.22' }) {
  return { method, url, headers: { origin: 'https://studio.example.com', 'sec-fetch-site': 'same-origin', ...headers }, socket: { remoteAddress },
    async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk; } };
}
const httpLogin = await handleMerchantAuthHttpRequest(httpRequest({
  url: '/api/merchant/login',
  headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.77' },
  chunks: ['{"phone":"13800138000","code":"123456","challengeId":"challenge_http_123456789"}']
}), deps);
assert.equal(httpLogin.statusCode, 200);
const blocked = await handleMerchantAuthHttpRequest(httpRequest({ url: '/api/merchant/logout', headers: { origin: 'https://other.example', 'sec-fetch-site': 'cross-site' } }), deps);
assert.equal(blocked.statusCode, 403);
assert.equal(otpProviderCalls, 1, 'cross-origin requests must be rejected before OTP provider invocation');
const blockedMetadata = await handleMerchantAuthHttpRequest(httpRequest({ url: '/api/merchant/logout', headers: { 'sec-fetch-site': 'same-site' } }), deps);
assert.equal(blockedMetadata.statusCode, 403);
const missingOrigin = await handleMerchantAuthHttpRequest({ method: 'POST', url: '/api/merchant/login', headers: { 'content-type': 'application/json' }, socket: { remoteAddress: '203.0.113.22' }, async *[Symbol.asyncIterator]() { yield '{}'; } }, deps);
assert.equal(missingOrigin.statusCode, 403);
assert.equal(otpProviderCalls, 1, 'missing-Origin requests must be rejected before OTP provider invocation');
const nonCanonicalOrigin = await handleMerchantAuthHttpRequest(httpRequest({ url: '/api/merchant/login', headers: { origin: 'https://studio.example.com/' }, chunks: ['{}'] }), deps);
assert.equal(nonCanonicalOrigin.statusCode, 403);
assert.equal(otpProviderCalls, 1, 'non-canonical Origin must be rejected before OTP provider invocation');
assert.match(httpLogin.headers['Set-Cookie'], /HttpOnly/);
assert.equal(httpLogin.body.success, true);

const missingIp = await handleMerchantAuthHttpRequest(httpRequest({
  url: '/api/merchant/login',
  headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.77' },
  chunks: ['{}'],
  remoteAddress: 'not-an-ip'
}), deps);
assert.equal(missingIp.statusCode, 503);
assert.equal(missingIp.body.error, 'trusted_client_ip_unavailable');

const httpLogout = await handleMerchantAuthHttpRequest(httpRequest({
  url: '/api/merchant/logout',
  headers: { cookie: httpLogin.headers['Set-Cookie'], 'x-csrf-token': httpLogin.body.csrfToken }
}), deps);
assert.equal(httpLogout.statusCode, 200);
assert.match(httpLogout.headers['Set-Cookie'], /Max-Age=0/);
const replayLogout = await handleMerchantAuthHttpRequest(httpRequest({ url: '/api/merchant/logout', headers: { cookie: httpLogin.headers['Set-Cookie'], 'x-csrf-token': httpLogin.body.csrfToken } }), deps);
assert.equal(replayLogout.statusCode, 401);
assert.equal(replayLogout.body.error, 'session_revoked');
const invalidCsrf = await handleMerchantAuthHttpRequest(httpRequest({ url: '/api/merchant/logout', headers: { cookie: httpLogin.headers['Set-Cookie'], 'x-csrf-token': 'short' } }), deps);
assert.equal(invalidCsrf.statusCode, 401);
assert.equal(invalidCsrf.body.error, 'csrf_token_invalid');

const wrongMethod = await handleMerchantAuthHttpRequest(httpRequest({
  method: 'GET', url: '/api/merchant/login'
}), deps);
assert.equal(wrongMethod.statusCode, 405);
assert.equal(wrongMethod.headers.Allow, 'POST');
for (const response of [httpLogin, blocked, blockedMetadata, missingOrigin, missingIp, httpLogout, replayLogout, invalidCsrf, wrongMethod]) {
  assert.equal(response.headers['Cache-Control'], 'no-store');
  assert.equal(response.headers.Pragma, 'no-cache');
  assert.equal(response.headers['Content-Type'].startsWith('application/json'), true);
}
console.log('Merchant auth HTTP composition tests passed');
