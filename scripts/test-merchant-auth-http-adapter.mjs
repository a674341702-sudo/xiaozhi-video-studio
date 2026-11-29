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
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json', 'content-length': 'bad' }, ['{}']))).statusCode, 400);
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['[' + 'x'.repeat(9000) + ']']))).statusCode, 413);
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['[]']))).error, 'json_object_required');
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['{bad']))).error, 'invalid_json');
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['"scalar"']))).error, 'json_object_required');
assert.equal((await readMerchantAuthJsonBody(await req({ 'content-type': 'application/json' }, ['{}']), { maxBytes: 0 })).error, 'invalid_request');
console.log('Merchant auth HTTP body boundary tests passed');
