/**
 * Safely apply a remote director storyboard to the local merchant timeline.
 * Asset ordering is accepted only when every uploaded asset is referenced once.
 * Partial or malformed plans enrich shot roles/captions but never drop media.
 */
export function applyDirectorStoryboard({
  storyboard,
  fallbackShotPlan = [],
  fallbackAssignments = [],
  visualAnalysis = [],
  assetCount = 0
} = {}) {
  const shotPlan = Array.from(fallbackShotPlan, shot => ({ ...shot }));
  const assignments = Array.from(fallbackAssignments, item => ({ ...item }));
  if (!shotPlan.length) return { shotPlan, orderedAssignments: assignments, applied: false, reordered: false };

  const normalized = (Array.isArray(storyboard) ? storyboard : []).slice(0, shotPlan.length).map((shot, shotIndex) => {
    const assetIndex = Number(shot?.asset_index ?? shot?.assetIndex);
    return {
      shotIndex,
      assetIndex: Number.isInteger(assetIndex) ? assetIndex : -1,
      role: typeof shot?.role === 'string' ? shot.role.trim().slice(0, 80) : '',
      caption: typeof shot?.caption === 'string' ? shot.caption.trim().slice(0, 120) : '',
      narration: typeof shot?.narration === 'string' ? shot.narration.trim().slice(0, 600) : '',
      shot_size: ['wide', 'medium', 'close_up', 'detail'].includes(shot?.shot_size) ? shot.shot_size : null,
      story_beat: ['hook', 'setup', 'reveal', 'detail', 'proof', 'cta'].includes(shot?.story_beat) ? shot.story_beat : 'setup',
      tip: typeof shot?.tip === 'string' ? shot.tip.trim().slice(0, 180) : '',
      motion: ['push_in','pull_out','pan_left_to_right','pan_right_to_left','tilt_up','tilt_down','cinematic_push_in','cinematic_pull_out','reveal_left_to_right','reveal_right_to_left','tilt_reveal_up','tilt_reveal_down'].includes(shot?.motion) ? shot.motion : '',
      transitionOut: shot?.transition_out === 'crossfade' ? 'crossfade' : 'cut',
      focus: Number.isFinite(Number(shot?.focus_x)) && Number.isFinite(Number(shot?.focus_y)) && Number(shot.focus_x) >= 0 && Number(shot.focus_x) <= 1 && Number(shot.focus_y) >= 0 && Number(shot.focus_y) <= 1 ? { x: Number(shot.focus_x), y: Number(shot.focus_y) } : null,
      durationSeconds: Number.isFinite(Number(shot?.duration_seconds)) && Number(shot.duration_seconds) > 0 ? Math.max(1.5, Math.min(12, Number(shot.duration_seconds))) : null
    };
  });

  for (const item of normalized) {
    if (!shotPlan[item.shotIndex]) continue;
    if (item.role) shotPlan[item.shotIndex].role = item.role;
    if (item.caption) shotPlan[item.shotIndex].caption = item.caption;
    if (item.narration) shotPlan[item.shotIndex].narration = item.narration;
    if (item.shot_size) shotPlan[item.shotIndex].shot_size = item.shot_size;
    shotPlan[item.shotIndex].story_beat = item.story_beat;
    if (item.tip) shotPlan[item.shotIndex].tip = item.tip;
    if (item.motion) shotPlan[item.shotIndex].motion = item.motion;
    shotPlan[item.shotIndex].transition_out = item.transitionOut;
    if (item.focus) shotPlan[item.shotIndex].focus = item.focus;
    if (item.durationSeconds) shotPlan[item.shotIndex].duration_seconds = item.durationSeconds;
  }

  const count = Math.max(0, Math.floor(Number(assetCount) || 0));
  const indices = normalized.map(item => item.assetIndex);
  const completeUniqueMapping = count > 0 && normalized.length === count && indices.every(index => Number.isInteger(index) && index >= 0 && index < count) && new Set(indices).size === count;
  const visualAssignments = completeUniqueMapping ? normalized.map(item => ({ fileIndex: item.assetIndex, shotIndex: item.shotIndex })) : assignments;
  const directorRoleShots = new Set(normalized.filter(item => item.role).map(item => item.shotIndex));
  const directorFocusShots = new Set(normalized.filter(item => item.focus).map(item => item.shotIndex));
  const directorMotionShots = new Set(normalized.filter(item => item.motion).map(item => item.shotIndex));
  const visualByAsset = new Map((Array.isArray(visualAnalysis) ? visualAnalysis : []).map(item => [Number(item?.asset_index), item]).filter(([index]) => Number.isInteger(index) && index >= 0));
  const supportedMotions = new Set(['push_in','pull_out','pan_left_to_right','pan_right_to_left','tilt_up','tilt_down','cinematic_push_in','cinematic_pull_out','reveal_left_to_right','reveal_right_to_left','tilt_reveal_up','tilt_reveal_down']);
  const inferMotion = hint => {
    const value = String(hint || '').trim();
    if (supportedMotions.has(value)) return value;
    if (/左.*右|从左向右|左到右/.test(value)) return 'reveal_left_to_right';
    if (/右.*左|从右向左|右到左/.test(value)) return 'reveal_right_to_left';
    if (/向上|上摇|上移/.test(value)) return 'tilt_reveal_up';
    if (/向下|下摇|下移/.test(value)) return 'tilt_reveal_down';
    if (/拉远|后退|全景/.test(value)) return 'cinematic_pull_out';
    if (/推进|推近|特写/.test(value)) return 'cinematic_push_in';
    return '';
  };
  visualAssignments.forEach(assignment => {
    const fileIndex = Number(assignment?.fileIndex);
    const shotIndex = Number(assignment?.shotIndex);
    const visual = visualByAsset.get(fileIndex);
    const shot = shotPlan[shotIndex];
    if (!visual || !shot) return;
    const role = typeof visual.role === 'string' ? visual.role.trim().slice(0, 80) : '';
    shot.visual_scene = typeof visual.scene === 'string' ? visual.scene.trim().slice(0, 80) : '';
    shot.visual_subject = typeof visual.subject === 'string' ? visual.subject.trim().slice(0, 120) : '';
    shot.visual_description = typeof visual.description === 'string' ? visual.description.trim().slice(0, 300) : '';
    shot.visual_ocr_text = typeof visual.ocr_text === 'string' ? visual.ocr_text.trim().slice(0, 500) : '';
    const hasConfidence = visual.confidence !== null && visual.confidence !== undefined && visual.confidence !== '';
    const confidence = hasConfidence && Number.isFinite(Number(visual.confidence))
      ? Math.max(0, Math.min(1, Number(visual.confidence)))
      : null;
    shot.visual_confidence = confidence;
    // Keep low-confidence observations visible for review, but do not let them
    // override the editor's fallback role, focus point, or camera movement.
    const visualDirectionTrusted = confidence === null || confidence >= 0.55;
    if (visualDirectionTrusted && !directorRoleShots.has(shotIndex) && role) shot.role = role;
    if (visualDirectionTrusted && !directorFocusShots.has(shotIndex) && Number.isFinite(Number(visual.focus_x)) && Number.isFinite(Number(visual.focus_y))) shot.focus = { x: Math.max(0, Math.min(1, Number(visual.focus_x))), y: Math.max(0, Math.min(1, Number(visual.focus_y))) };
    const inferredMotion = visualDirectionTrusted ? inferMotion(visual.motion_hint) : '';
    if (!directorMotionShots.has(shotIndex) && inferredMotion) shot.motion = inferredMotion;
  });
  if (!normalized.length) return { shotPlan, orderedAssignments: assignments, applied: false, reordered: false };
  if (!completeUniqueMapping) {
    return { shotPlan, orderedAssignments: assignments, applied: true, reordered: false };
  }

  return {
    shotPlan,
    orderedAssignments: normalized.map(item => ({
      fileIndex: item.assetIndex,
      shotIndex: item.shotIndex
    })),
    applied: true,
    reordered: true
  };
}
