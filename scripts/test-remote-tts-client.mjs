import assert from 'node:assert/strict';
import {
  getRemoteTtsEndpoint,
  isRemoteTtsConfigured,
  checkRemoteTtsHealth,
  getRemoteTtsVoiceCatalog,
  synthesizeMerchantVoice
} from '../src/tts/remote-tts-client.js';

const originalConfig = globalThis.XIAOZHI_CONFIG;
const originalFetch = globalThis.fetch;
try {
  globalThis.XIAOZHI_CONFIG = { ttsEndpoint: '' };
  assert.equal(getRemoteTtsEndpoint(), '');
  assert.equal(isRemoteTtsConfigured(), false);

  globalThis.XIAOZHI_CONFIG = { ttsEndpoint: 'https://tts.example.test/' };
  assert.equal(getRemoteTtsEndpoint(), 'https://tts.example.test');
  assert.equal(isRemoteTtsConfigured(), true);

  globalThis.fetch = async url => {
    assert.equal(url, 'https://tts.example.test/health');
    return { ok: true, json: async () => ({ ready: true, engine: 'Hojo test' }) };
  };
  assert.deepEqual(await checkRemoteTtsHealth(), {
    configured: true, ready: true, engine: 'Hojo test', error: ''
  });

  globalThis.fetch = async url => ({
    ok: true,
    json: async () => ({
      voice_catalog: [
        { id: 'hojo_zh_f_01', name: '温柔女声', gender: 'female', style: '温柔亲切' },
        { id: 'kokoro_zh_01', name: '男声样本', gender: 'male', style: '自然沉稳' },
        { id: 'bad id', name: '无效 ID' }
      ]
    })
  });
  assert.deepEqual(await getRemoteTtsVoiceCatalog(), [
    { id: 'hojo_zh_f_01', name: '温柔女声', gender: 'female', style: '温柔亲切' },
    { id: 'kokoro_zh_01', name: '男声样本', gender: 'male', style: '自然沉稳' }
  ], 'the UI catalog must use the server-advertised verified voice IDs and reject malformed IDs');

  const pcm = new Uint8Array(1100);
  pcm.set(new TextEncoder().encode('RIFF'), 0);
  pcm.set(new TextEncoder().encode('WAVE'), 8);
  const wav = new Blob([pcm], { type: 'audio/wav' });
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://tts.example.test/v1/tts');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), { text: '欢迎来到小智视频。', voice: 'hojo_zh_f_01' });
    return { ok: true, headers: { get: name => name === 'content-type' ? 'audio/wav' : null }, blob: async () => wav };
  };
  const generated = await synthesizeMerchantVoice({ text: '欢迎来到小智视频。' });
  assert.equal(generated.type, 'audio/wav');
  assert.equal(generated.size, 1100);

  await assert.rejects(() => synthesizeMerchantVoice({ text: '' }), /不能为空/);
  await assert.rejects(() => synthesizeMerchantVoice({ text: '甲'.repeat(601) }), /超过600字/);
  await assert.rejects(() => synthesizeMerchantVoice({ text: '测试', voice: 'hojo_zh_m_01' }), /不在服务端已验证的中文音色目录/);

  globalThis.XIAOZHI_CONFIG = { ttsEndpoint: 'http://not-secure.example.test' };
  assert.throws(() => getRemoteTtsEndpoint(), /HTTPS/);
} finally {
  globalThis.fetch = originalFetch;
  if (originalConfig === undefined) delete globalThis.XIAOZHI_CONFIG;
  else globalThis.XIAOZHI_CONFIG = originalConfig;
}
console.log('统一中文 TTS 客户端契约测试通过');
