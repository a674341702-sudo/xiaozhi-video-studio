import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
for (const phrase of ['自动 AI 配音尚未上线','手机录音','导入自己已有','独立技术评估阶段','国内分发','Android/微信浏览器','非商业用途限制','不会在用户不知情时从海外站点下载','不会擅自启用收费 API']) {
  assert.ok(readme.includes(phrase), 'README must state product capability boundary: ' + phrase);
}
assert.ok(!/已经支持自动AI配音|一键生成中文语音已上线/.test(readme), 'README must not claim unshipped AI voice generation');
console.log('Product capability claims passed: Chinese AI TTS status is explicit and conservative.');
