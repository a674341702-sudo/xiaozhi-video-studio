/**
 * Safely apply a remote director storyboard to the local merchant timeline.
 * Asset ordering is accepted only when every uploaded asset is referenced once.
 * Partial or malformed plans enrich shot roles/captions but never drop media.
 */
export function applyDirectorStoryboard({
  storyboard,
  fallbackShotPlan = [],
  fallbackAssignments = [],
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

  if (!normalized.length) return { shotPlan, orderedAssignments: assignments, applied: false, reordered: false };
    const count = Math.max(0, Math.floor(Number(assetCount) || 0));
  const indices = normalized.map(item => item.assetIndex);
  const completeUniqueMapping = count > 0 &&
    normalized.length === count &&
    indices.every(index => Number.isInteger(index) && index >= 0 && index < count) &&
    new Set(indices).size === count;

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
