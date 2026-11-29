/**
 * Adapt validated AI script data to the existing merchant workflow's shot-plan shape.
 * Visual text remains a filming suggestion; it is never treated as generated media.
 */
const clean = (value, max) => Array.from(String(value ?? '').trim()).slice(0, max).join('');

export function adaptMerchantAiScript(script) {
  if (!script || typeof script !== 'object' || !Array.isArray(script.shots) ||
      script.shots.length < 3 || script.shots.length > 8) {
    throw new Error('A validated merchant AI script with 3 to 8 shots is required');
  }

  const tooLong = (value, max) => typeof value !== 'string' || Array.from(value.trim()).length > max;
  if (tooLong(script.title, 80) || tooLong(script.hook, 120) ||
      tooLong(script.narration, 480) || tooLong(script.cta, 100)) {
    throw new Error('Merchant AI script contains an overlong text field');
  }
  const title = clean(script.title, 80);
  const hook = clean(script.hook, 120);
  const narration = clean(script.narration, 480);
  const cta = clean(script.cta, 100);
  if (!title || !hook || !narration || !cta) {
    throw new Error('Merchant AI script is missing required text');
  }

  const shotPlan = script.shots.map((shot, index) => {
    if (tooLong(shot?.visual, 180) || tooLong(shot?.caption, 48)) {
      throw new Error('Merchant AI script contains an overlong shot field at index ' + index);
    }
    const role = clean(shot?.visual, 180);
    const caption = clean(shot?.caption, 48);
    const durationSeconds = Number(shot?.durationSeconds);
    if (!role || !caption || !Number.isFinite(durationSeconds) ||
        durationSeconds < 2 || durationSeconds > 12) {
      throw new Error('Merchant AI script contains an invalid shot at index ' + index);
    }
    return {
      role,
      caption,
      tip: '画面建议：' + role + '。请使用商家自己拍摄并确认有权使用的真实素材。',
      visualSuggestion: role,
      durationSeconds: Math.round(durationSeconds * 10) / 10
    };
  });

  return {
    title,
    hook,
    narration,
    cta,
    shotPlan,
    captions: shotPlan.map(shot => shot.caption),
    narrationLines: [narration],
    totalPlannedSeconds: Math.round(shotPlan.reduce((sum, shot) => sum + shot.durationSeconds, 0) * 10) / 10
  };
}
