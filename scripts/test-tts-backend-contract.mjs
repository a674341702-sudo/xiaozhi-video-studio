import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [app, dockerfile, deploy, requirements, license, startup] = await Promise.all([
  readFile(new URL('../backend/modelscope-tts/app.py', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/Dockerfile', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/ms_deploy.json', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/requirements.txt', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/vendor/hojo/LICENSE.txt', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/start.sh', import.meta.url), 'utf8')
]);

const deployment = JSON.parse(deploy);
assert.equal(deployment.sdk_type, 'docker');
assert.equal(deployment.port, 7860);
assert.equal(deployment.resource_configuration, 'platform/2v-cpu-16g-mem');
assert.match(dockerfile, /modelscope-registry\.cn-beijing\.cr\.aliyuncs\.com/);
assert.match(dockerfile, /yovoice-v0\.9\.0-cli-linux-x64\.zip/);
assert.match(dockerfile, /sha256sum -c/);
assert.match(dockerfile, /CMD \["\/app\/start\.sh"\]/);
assert.match(startup, /models download kokoro-1\.1-zh-q8 --source modelscope/);
assert.match(startup, /serve --data-dir/);
assert.match(app, /@app\.get\("\/health"\)/);
assert.match(app, /@app\.post\("\/v1\/tts"\)/);
assert.match(app, /np\.isfinite\(waveform\)\.all\(\)/);
assert.match(app, /KOKORO_MODEL_ID = "kokoro-1\.1-zh-q8"/);
assert.match(app, /"xiaozhi_zh_f_warm": \{"speaker": "zf_001"/);
assert.match(app, /"xiaozhi_zh_m_steady": \{"speaker": "zm_009"/);
assert.match(app, /YOVOICE_API_URL/);
assert.match(app, /httpx\.post/);
assert.match(requirements, /httpx==0\.28\.1/);
assert.match(license, /Apache License/);
console.log('统一 TTS Kokoro 四音色后端契约测试通过');
