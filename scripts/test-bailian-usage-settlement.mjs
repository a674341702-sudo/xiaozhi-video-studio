import assert from 'node:assert/strict';
import { getBailianActualTokens } from '../server/ai-gateway/server.mjs';

assert.equal(getBailianActualTokens({
  content: 'script',
  model: 'qwen3.7-plus',
  usage: { promptTokens: 12, completionTokens: 9, totalTokens: 21 }
}), 21);

for (const usage of [null, undefined, {}, { totalTokens: null }, { totalTokens: '21' }, { totalTokens: -1 }, { totalTokens: 1.5 }, { totalTokens: Number.MAX_SAFE_INTEGER + 1 }]) {
  assert.throws(
    () => getBailianActualTokens({ usage }),
    /usage is unavailable or invalid/,
    `invalid usage must not be settled: ${JSON.stringify(usage)}`
  );
}
assert.throws(() => getBailianActualTokens(null), /usage is unavailable or invalid/);
console.log('Bailian usage settlement validation tests passed');
