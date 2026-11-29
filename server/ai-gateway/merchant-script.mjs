const MAX_TEXT = 500;
const MAX_SHOTS = 8;

function cleanText(value, max = MAX_TEXT) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

function hasUnsafeLength(value, max) {
  return typeof value !== 'string' || Array.from(value.trim()).length > max;
}

function readBriefText(brief, key, max) {
  const value = brief[key];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new Error(`Merchant field "${key}" must be text`);
  if (hasUnsafeLength(value, max)) throw new Error(`Merchant field "${key}" is too long`);
  return cleanText(value, max);
}

export function createMerchantScriptMessages(brief = {}) {
  if (!brief || typeof brief !== 'object' || Array.isArray(brief)) {
    throw new Error('Merchant brief must be an object');
  }
  const merchant = {
    name: readBriefText(brief, 'name', 80),
    industry: readBriefText(brief, 'industry', 60),
    location: readBriefText(brief, 'location', 120),
    sellingPoints: readBriefText(brief, 'sellingPoints', 400),
    offer: readBriefText(brief, 'offer', 160),
    restrictions: readBriefText(brief, 'restrictions', 240),
    tone: readBriefText(brief, 'tone', 40) || '自然、真实、有吸引力',
    targetDuration: Math.min(60, Math.max(15, Number.isFinite(Number(brief.targetDuration)) ? Math.round(Number(brief.targetDuration)) : 30))
  };
  if (!merchant.name || !merchant.industry) {
    throw new Error('Merchant name and industry are required');
  }
  const system = [
    '你是中国大陆本地商家短视频策划助手。',
    '只根据用户提供的事实写作，不得编造价格、折扣、资质、销量、排名、地址、营业时间或承诺。',
    '若优惠或地址未提供，不得自行补充；不得暗示无法证实的效果。',
    '输出必须是严格 JSON，不要 Markdown，不要代码围栏。',
    '字段格式：title:string, hook:string, narration:string, cta:string, shots:Array<{visual:string,caption:string,durationSeconds:number}>。',
    'shots 必须 3 至 8 条；caption 每条最多 48 个 Unicode 字符；durationSeconds 每条 2 至 12 秒。',
    'narration 最多 480 个 Unicode 字符；内容口语化、适合普通话朗读。',
    '视觉建议优先使用商家自己拍摄的真实素材，不要求生成不存在的门店或商品画面。'
  ].join('\n');
  const user = [
    '请为以下商家制作短视频脚本与镜头计划。',
    JSON.stringify(merchant),
    '目标时长约 ' + merchant.targetDuration + ' 秒。镜头时长总和尽量接近目标时长。',
    '只返回符合约定字段的 JSON。'
  ].join('\n');
  return [{ role: 'system', content: system }, { role: 'user', content: user }];
}

export function parseMerchantScriptResponse(content) {
  if (typeof content !== 'string' || !content.trim() || content.length > 20_000) {
    throw new Error('AI script response is empty or too large');
  }
  let parsed;
  try { parsed = JSON.parse(content); }
  catch { throw new Error('AI script response must be valid JSON'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI script response must be an object');
  }
  if (hasUnsafeLength(parsed.title, 80) || hasUnsafeLength(parsed.hook, 120) ||
      hasUnsafeLength(parsed.narration, 480) || hasUnsafeLength(parsed.cta, 100)) {
    throw new Error('AI script contains an overlong text field');
  }
  const title = cleanText(parsed.title, 80);
  const hook = cleanText(parsed.hook, 120);
  const narration = cleanText(parsed.narration, 480);
  const cta = cleanText(parsed.cta, 100);
  if (!title || !hook || !narration || !cta) throw new Error('AI script is missing required text fields');
  if (!Array.isArray(parsed.shots) || parsed.shots.length < 3 || parsed.shots.length > MAX_SHOTS) {
    throw new Error('AI script must contain between 3 and 8 shots');
  }
  const shots = parsed.shots.map((shot) => {
    if (hasUnsafeLength(shot?.visual, 180) || hasUnsafeLength(shot?.caption, 48)) {
      throw new Error('AI script contains an overlong shot field');
    }
    const visual = cleanText(shot.visual, 180);
    const caption = cleanText(shot.caption, 48);
    const durationSeconds = Number(shot.durationSeconds);
    if (!visual || !caption || !Number.isFinite(durationSeconds) || durationSeconds < 2 || durationSeconds > 12) {
      throw new Error('AI script contains an invalid shot');
    }
    return { visual, caption, durationSeconds: Math.round(durationSeconds * 10) / 10 };
  });
  return { title, hook, narration, cta, shots };
}
