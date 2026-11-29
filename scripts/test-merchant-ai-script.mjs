import assert from 'node:assert/strict';
import { createMerchantScriptMessages, parseMerchantScriptResponse } from '../server/ai-gateway/merchant-script.mjs';

const messages = createMerchantScriptMessages({
  name: '云朵咖啡',
  industry: '咖啡店',
  location: '昆明',
  sellingPoints: '手冲咖啡、安静座位',
  offer: '',
  restrictions: '不要编造折扣',
  targetDuration: 30
});
assert.equal(messages.length, 2);
assert.equal(messages[0].role, 'system');
assert.match(messages[0].content, /不得编造价格/);
assert.match(messages[1].content, /云朵咖啡/);
assert.throws(() => createMerchantScriptMessages({ industry: '咖啡店' }), /name and industry/);
assert.throws(() => createMerchantScriptMessages(null), /brief must be an object/);
assert.throws(() => createMerchantScriptMessages({ name: { value: '店' }, industry: '餐饮' }), /name.*must be text/);
assert.throws(() => createMerchantScriptMessages({ name: '超'.repeat(81), industry: '餐饮' }), /name.*too long/);
assert.throws(() => createMerchantScriptMessages({ name: '店', industry: '餐饮', sellingPoints: ['卖点'] }), /sellingPoints.*must be text/);
assert.equal(createMerchantScriptMessages({ name: '店', industry: '餐饮', targetDuration: 999 })[1].content.includes('60 秒'), true);

const valid = {
  title: '来坐坐，喝杯咖啡',
  hook: '想找个安静地方放松一下？',
  narration: '这里有手冲咖啡，也有适合安静坐一会儿的位置。',
  cta: '欢迎到店体验',
  shots: [
    { visual: '展示门店门头', caption: '发现附近的咖啡店', durationSeconds: 5 },
    { visual: '展示手冲制作过程', caption: '手冲咖啡，慢慢享受', durationSeconds: 8 },
    { visual: '展示店内座位', caption: '找个位置放松一下', durationSeconds: 7 }
  ]
};
assert.deepEqual(parseMerchantScriptResponse(JSON.stringify(valid)), valid);
assert.throws(() => parseMerchantScriptResponse('not json'), /valid JSON/);
assert.throws(() => parseMerchantScriptResponse(JSON.stringify({ ...valid, shots: valid.shots.slice(0, 2) })), /between 3 and 8/);
assert.throws(() => parseMerchantScriptResponse(JSON.stringify({ ...valid, shots: [{ ...valid.shots[0], durationSeconds: 99 }, ...valid.shots.slice(1)] })), /invalid shot/);
assert.throws(() => parseMerchantScriptResponse(JSON.stringify({ ...valid, shots: [{ ...valid.shots[0], caption: '超'.repeat(60) }, ...valid.shots.slice(1)] })), /overlong shot field/);
assert.throws(() => parseMerchantScriptResponse(JSON.stringify({ ...valid, narration: '' })), /missing required/);
assert.throws(() => parseMerchantScriptResponse('x'.repeat(20_001)), /empty or too large/);
console.log('Merchant AI script contract tests passed');
