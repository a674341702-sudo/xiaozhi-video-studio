import assert from 'node:assert/strict';
import { adaptMerchantAiScript } from '../src/merchant-ai-script-adapter.js';

const source = {
  title: '咖啡店探店',
  hook: '找个地方喝杯咖啡',
  narration: '这里提供手冲咖啡和舒适座位。',
  cta: '欢迎到店了解',
  shots: [
    { visual: '拍摄门店外观', caption: '先看看门店外观', durationSeconds: 4 },
    { visual: '拍摄手冲过程', caption: '手冲咖啡制作过程', durationSeconds: 8 },
    { visual: '拍摄店内座位', caption: '店内座位与环境', durationSeconds: 6 }
  ]
};
const adapted = adaptMerchantAiScript(source);
assert.equal(adapted.title, source.title);
assert.equal(adapted.hook, source.hook);
assert.equal(adapted.narration, source.narration);
assert.equal(adapted.cta, source.cta);
assert.equal(adapted.shotPlan.length, 3);
assert.deepEqual(adapted.captions, source.shots.map(shot => shot.caption));
assert.equal(adapted.shotPlan[1].role, '拍摄手冲过程');
assert.equal(adapted.shotPlan[1].durationSeconds, 8);
assert.match(adapted.shotPlan[1].tip, /真实素材/);
assert.equal(adapted.totalPlannedSeconds, 18);
assert.deepEqual(adapted.narrationLines, [source.narration]);
assert.throws(() => adaptMerchantAiScript({ ...source, shots: [] }), /3 to 8 shots/);
assert.throws(() => adaptMerchantAiScript({ ...source, title: '' }), /missing required text/);
assert.throws(() => adaptMerchantAiScript({ ...source, title: '超'.repeat(81) }), /overlong text field/);
assert.throws(() => adaptMerchantAiScript({ ...source, shots: [{ ...source.shots[0], caption: '超'.repeat(49) }, ...source.shots.slice(1)] }), /overlong shot field/);
assert.throws(() => adaptMerchantAiScript({ ...source, shots: [{ ...source.shots[0], durationSeconds: 99 }, ...source.shots.slice(1)] }), /invalid shot/);
console.log('Merchant AI script adapter tests passed');
