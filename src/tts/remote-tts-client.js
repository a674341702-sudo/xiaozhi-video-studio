const MAX_TTS_WAV_BYTES = 40 * 1024 * 1024;
const FALLBACK_CHINESE_VOICES = new Set(['xiaozhi_zh_f_warm','xiaozhi_zh_f_clear','xiaozhi_zh_f_soft','xiaozhi_zh_f_sweet','xiaozhi_zh_f_mature','xiaozhi_zh_f_lively','xiaozhi_zh_m_steady','xiaozhi_zh_m_bright','xiaozhi_zh_m_deep','xiaozhi_zh_m_natural']);
let remoteChineseVoiceIds = new Set(FALLBACK_CHINESE_VOICES);
const KNOWN_VOICE_LABELS = Object.freeze({
  xiaozhi_zh_f_warm: '温柔女声',
  xiaozhi_zh_f_clear: '清晰女声',
  xiaozhi_zh_m_steady: '沉稳男声',
  xiaozhi_zh_m_bright: '阳光男声',
  xiaozhi_zh_f_soft: '柔和女声',
  xiaozhi_zh_f_sweet: '甜美女声',
  xiaozhi_zh_f_mature: '成熟女声',
  xiaozhi_zh_f_lively: '活力女声',
  xiaozhi_zh_m_deep: '磁性男声',
  xiaozhi_zh_m_natural: '自然男声'
});

export function getRemoteTtsEndpoint() {
  const configured = globalThis.XIAOZHI_CONFIG?.ttsEndpoint;
  if (typeof configured !== 'string' || !configured.trim()) return '';
  const endpoint = configured.trim().replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error('统一配音服务地址配置不正确');
  }
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new Error('统一配音服务必须使用 HTTPS');
  }
  return endpoint;
}

export function isRemoteTtsConfigured() {
  try {
    return Boolean(getRemoteTtsEndpoint());
  } catch {
    return false;
  }
}

async function readError(response) {
  try {
    const payload = await response.json();
    return payload.detail || payload.message || payload.error || '';
  } catch {
    return '';
  }
}

export async function getRemoteTtsVoiceCatalog({ signal } = {}) {
  const endpoint = getRemoteTtsEndpoint();
  if (!endpoint) return [];
  const response = await fetch(endpoint + '/health', { method: 'GET', signal, cache: 'no-store' });
  if (!response.ok) throw new Error('配音音色目录读取失败（HTTP ' + response.status + '）');
  const payload = await response.json();
  if (payload.ready !== true) {
    remoteChineseVoiceIds = new Set();
    return [];
  }
  const catalog = Array.isArray(payload.voice_catalog) ? payload.voice_catalog : [];
  const verified = catalog.filter(item =>
    item && typeof item.id === 'string' && /^[a-zA-Z0-9_-]{2,64}$/.test(item.id) &&
    typeof item.name === 'string' && item.name.trim()
  ).map(item => ({
    id: item.id,
    name: item.name.trim(),
    gender: typeof item.gender === 'string' ? item.gender : '',
    style: typeof item.style === 'string' ? item.style : ''
  }));
  remoteChineseVoiceIds = new Set(verified.map(item => item.id));
  return verified;
}

export async function checkRemoteTtsHealth({ signal } = {}) {
  const endpoint = getRemoteTtsEndpoint();
  if (!endpoint) return { configured: false, ready: false };
  const response = await fetch(endpoint + '/health', { method: 'GET', signal, cache: 'no-store' });
  if (!response.ok) throw new Error('配音服务健康检查失败（HTTP ' + response.status + '）');
  const payload = await response.json();
  return { configured: true, ready: payload.ready === true, engine: payload.engine || '', error: payload.error || '' };
}

export async function synthesizeMerchantVoice({ text, voice = 'xiaozhi_zh_f_warm', signal } = {}) {
  const endpoint = getRemoteTtsEndpoint();
  if (!endpoint) throw new Error('统一中文配音服务尚未配置');
  const narration = String(text || '').trim();
  if (!narration) throw new Error('配音文案不能为空');
  if (narration.length > 600) throw new Error('配音文案超过600字，请先精简');
  if (!remoteChineseVoiceIds.has(voice)) throw new Error('所选音色不在服务端已验证的中文音色目录中，请刷新音色列表');

  const response = await fetch(endpoint + '/v1/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'audio/wav' },
    body: JSON.stringify({ text: narration, voice }),
    signal,
    cache: 'no-store'
  });
  if (!response.ok) {
    const detail = await readError(response);
    throw new Error(detail || ('AI 配音服务返回错误（HTTP ' + response.status + '）'));
  }
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('audio/wav')) {
    throw new Error('AI 配音服务没有返回 WAV 音频');
  }
  const blob = await response.blob();
  if (blob.size < 1024 || blob.size > MAX_TTS_WAV_BYTES) {
    throw new Error('AI 配音文件大小异常，已停止导入');
  }
  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const signature = new TextDecoder().decode(header);
  if (signature.slice(0, 4) !== 'RIFF' || signature.slice(8, 12) !== 'WAVE') {
    throw new Error('AI 配音文件不是有效的 WAV 音频');
  }
  return blob;
}
