import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const phoneTest = readFileSync(new URL('../docs/V1.0_PHONE_TEST.md', import.meta.url), 'utf8');
for (const phrase of ['自动 AI 配音尚未上线','手机录音','导入自己已有','独立技术评估阶段','国内分发','Android/微信浏览器','非商业用途限制','不会在用户不知情时从海外站点下载','不会擅自启用收费 API']) {
  assert.ok(readme.includes(phrase), 'README must state product capability boundary: ' + phrase);
}
assert.ok(!/已经支持自动AI配音|一键生成中文语音已上线/.test(readme), 'README must not claim unshipped AI voice generation');
assert.ok(phoneTest.includes('打开页面不会下载语音模型'), 'Phone test guide must not imply that TTS lab downloads a model');
assert.ok(phoneTest.includes('中文 AI TTS 模型尚未正式接入'), 'Phone test guide must state that AI TTS is not shipped');
assert.ok(!phoneTest.includes('第一次打开中文配音实验室需要联网下载第三方语音模型'), 'Remove obsolete model-download instructions');
console.log('Product capability claims passed: README and Android test guide agree that Chinese AI TTS is not shipped.');
