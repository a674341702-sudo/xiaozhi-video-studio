import assert from 'node:assert/strict';
import { getAiServiceContract } from '../src/ai-service-client.js';
import { getImageToVideoCapabilities, generateImageToVideoClip } from '../src/image-to-video-client.js';

assert.ok(getAiServiceContract().includes('imageToVideo'));

const config = { aiEndpoint: 'https://sn.example.com' };
const capability = await getImageToVideoCapabilities({
  config,
  fetchImpl: async (url, options) => {
    assert.equal(url, 'https://sn.example.com/v1/capabilities');
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    return { ok: true, status: 200, json: async () => ({
      success: true, image_to_video: true, image_to_video_engine: 'wan2.2-ti2v-5b'
    }) };
  }
});
assert.deepEqual(capability, { configured: true, available: true, engine: 'wan2.2-ti2v-5b' });

const unavailable = await getImageToVideoCapabilities({
  config: { aiEndpoint: 'https://sn.example.com' },
  fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({
    success: true, image_to_video: false, image_to_video_engine: null
  }) })
});
assert.equal(unavailable.available, false);

const source = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
source.name = 'shop.jpg';
let request;
await assert.rejects(() => generateImageToVideoClip({
  image: source, prompt: '镜头缓慢推进，保持门店主体稳定', config,
  capabilities: capability, enabled: false,
  fetchImpl: async () => { throw new Error('must not call'); }
}), /尚未由用户明确启用/);
const video = await generateImageToVideoClip({
  image: source, prompt: '镜头缓慢推进，保持门店主体稳定', config,
  capabilities: capability, enabled: true,
  fetchImpl: async (url, options) => {
    request = { url, options };
    return {
      ok: true, status: 200,
      headers: { get: name => name === 'content-type' ? 'video/mp4' : null },
      blob: async () => new Blob([new Uint8Array(2048)], { type: 'video/mp4' })
    };
  }
});
assert.equal(request.url, 'https://sn.example.com/v1/video/generate');
assert.equal(request.options.method, 'POST');
assert.equal(request.options.credentials, 'omit');
assert.equal(request.options.headers.Accept, 'video/mp4');
assert.equal(request.options.body.get('prompt'), '镜头缓慢推进，保持门店主体稳定');
assert.equal(request.options.body.get('orientation'), 'portrait');
assert.equal(video.type, 'video/mp4');
assert.equal(video.name, 'sn-ai-hero-shot.mp4');

await assert.rejects(() => generateImageToVideoClip({
  image: source, prompt: '太短', config, capabilities: capability, enabled: true,
  fetchImpl: async () => { throw new Error('must not call'); }
}), /8到2000/);
await assert.rejects(() => generateImageToVideoClip({
  image: source, prompt: '镜头缓慢推进，保持门店主体稳定', config,
  capabilities: unavailable, enabled: true, fetchImpl: async () => { throw new Error('must not call'); }
}), /没有报告 Wan 2.2/);

console.log('Image-to-video client tests passed');
