import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [workflow, client, indexHtml, config, music, voiceProfilesText] = await Promise.all([
  readFile(new URL('../src/auto-workflow.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/tts/remote-tts-client.js', import.meta.url), 'utf8'),
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../public/xiaozhi-config.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/default-music.js', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/voice-profiles.example.json', import.meta.url), 'utf8')
]);

const voiceProfiles = JSON.parse(voiceProfilesText);
assert.deepEqual(voiceProfiles.voices.map(voice => voice.id), [
  'xiaozhi_zh_f_warm', 'xiaozhi_zh_f_clear',
  'xiaozhi_zh_m_steady', 'xiaozhi_zh_m_bright'
], 'the first-release voice profile contract must define two female and two male slots');
assert.equal(voiceProfiles.voices.filter(voice => voice.gender === 'female').length, 2);
assert.equal(voiceProfiles.voices.filter(voice => voice.gender === 'male').length, 2);
assert.ok(voiceProfiles.voices.every(voice => voice.model_id === 'kokoro-1.1-zh-q8' && voice.speaker_id),
  'each voice must map to a native Kokoro Mandarin speaker');

assert.match(workflow, /synthesizeMerchantVoice/);
assert.match(workflow, /isRemoteTtsConfigured/);
assert.match(workflow, /id="xzw-ai-voice"/);
assert.match(workflow, /第一版目标为 2 女声 \+ 2 男声/);
assert.match(workflow, /<option value="xiaozhi_zh_f_warm"(?: selected)?>/);
assert.match(workflow, /<option value="xiaozhi_zh_f_clear">/);
assert.match(workflow, /id="xzw-ai-voice-preview"/);
assert.match(workflow, /synthesizeMerchantVoice\(\{/);
assert.match(workflow, /小智AI普通话配音\.wav/);
assert.match(workflow, /replaceChildren\(player\)/);
assert.match(workflow, /<option value="xiaozhi_zh_m_steady">/);
assert.match(workflow, /<option value="xiaozhi_zh_m_bright">/);
assert.match(workflow, /let voiceFile = \$\('xzw-voice'\)\.files\?\.\[0\] \|\| pendingVoiceFile/);
assert.match(workflow, /voiceFile = new File\(\[wav\], '小智AI普通话配音\.wav'/);
assert.match(workflow, /pendingVoiceFile = voiceFile/);
assert.match(workflow, /createDefaultMusicFile\(\{ industry: profile\.industry \}\)/);
assert.match(workflow, /if \(!voiceFile\) missingAudio\.push\(isRemoteTtsConfigured\(\)/);
assert.match(client, /response\.headers\.get\('content-type'\)/);
assert.match(client, /signature\.slice\(0, 4\) !== 'RIFF'/);
assert.match(client, /MAX_TTS_WAV_BYTES/);
assert.ok(indexHtml.indexOf('xiaozhi-config.js') < indexHtml.indexOf('./src/main.js'),
  'central endpoint configuration must load before app initialization');
assert.match(config, /ttsEndpoint: ''/);
assert.match(music, /schedulePad/);
assert.match(music, /scheduleBass/);
assert.match(music, /schedulePluck/);

console.log('商家工作流统一 AI 人声与自动配乐接入契约测试通过');
