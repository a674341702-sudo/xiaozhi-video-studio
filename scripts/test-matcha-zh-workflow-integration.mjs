import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../src/auto-workflow.js', import.meta.url), 'utf8');
assert.match(workflow, /createSherpaMatchaZhClient/);
assert.match(workflow, /id="xzw-ai-voice"/);
assert.match(workflow, /id="xzw-ai-voice-status"/);
assert.match(workflow, /id="xzw-ai-voice-speed"/);
assert.match(workflow, /id="xzw-ai-voice" type="button" disabled/, 'the non-commercial Matcha model must not be offered to merchants');
assert.match(workflow, /仅限非商业用途|仅限非商业/, 'the licensing restriction must be visible in the merchant workflow');
assert.match(workflow, /首次加载中文 AI 配音模型约需下载160MB/);
assert.match(workflow, /method: 'HEAD'/, 'the UI must verify the same-origin worker asset before initializing');
assert.match(workflow, /await matchaZhClient\.ready/);
assert.match(workflow, /matchaZhClient\.generate\(narration/);
assert.match(workflow, /pendingVoiceFile = file/);
assert.match(workflow, /URL\.createObjectURL\(file\)/);
assert.match(workflow, /matchaZhClient\.dispose\(\)/, 'the heavy worker must be released when the workflow closes');
assert.match(workflow, /手机录音或上传配音/, 'the existing manual voice fallback must remain available');
console.log('Chinese Matcha TTS workflow integration contract tests passed.');
