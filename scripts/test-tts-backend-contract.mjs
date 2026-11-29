import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [app, dockerfile, deploy, requirements, license] = await Promise.all([
  readFile(new URL('../backend/modelscope-tts/app.py', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/Dockerfile', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/ms_deploy.json', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/requirements.txt', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/vendor/hojo/LICENSE.txt', import.meta.url), 'utf8')
]);

const deployment = JSON.parse(deploy);
assert.equal(deployment.sdk_type, 'docker');
assert.equal(deployment.port, 7860);
assert.equal(deployment.resource_configuration, 'platform/2v-cpu-16g-mem');
assert.match(dockerfile, /modelscope-registry\.cn-beijing\.cr\.aliyuncs\.com/);
assert.match(dockerfile, /--port", "7860"/);
assert.match(dockerfile, /COPY vendor\/hojo\//);
assert.match(app, /@app\.get\("\/health"\)/);
assert.match(app, /@app\.post\("\/v1\/tts"\)/);
assert.match(app, /np\.isfinite\(waveform\)\.all\(\)/);
assert.match(app, /peak <= 1e-6/);
assert.match(app, /RATE_LIMIT_PER_MINUTE/);
assert.match(app, /ALLOWED_VOICES = \{"hojo_zh_f_01", "hojo_zh_f_02"\}/);
assert.doesNotMatch(app, /hojo_zh_m_01|hojo_zh_m_02/);
assert.match(requirements, /onnxruntime==1\.21\.1/);
assert.match(requirements, /WeTextProcessing/);
assert.match(requirements, /httpx==0\\.28\\.1/);
assert.match(license, /Apache License/);
console.log('统一 TTS 后端部署配置契约测试通过');
