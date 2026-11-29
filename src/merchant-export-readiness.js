/**
 * Guard the merchant workflow's export action against empty, invalid, or
 * out-of-range visual timelines. The general editor keeps its own export path.
 */
export function getMerchantExportReadiness(composition) {
  const clips = Array.isArray(composition?.clips) ? composition.clips : [];
  const rawDuration = Number(composition?.duration);
  const durationIsValid = Number.isFinite(rawDuration) && rawDuration > 0 && rawDuration <= 86400;
  const timelineDuration = durationIsValid ? rawDuration : 0;
  const visualClips = clips.filter(clip => ['image', 'video'].includes(clip?.type));

  const validVisualClips = visualClips.filter(clip => {
    const startTime = Number(clip.startTime);
    const clipDuration = Number(clip.duration);
    const endTime = startTime + clipDuration;
    return Number.isFinite(startTime) && startTime >= 0 && startTime <= 86400 &&
      Number.isFinite(clipDuration) && clipDuration > 0 && clipDuration <= 86400 &&
      Number.isFinite(endTime) && endTime <= 86400;
  });

  if (!validVisualClips.length) {
    return { ready: false, reason: '还没有可导出的视频画面。请先上传照片或视频，并点击“确认后自动编排”。' };
  }
  if (!durationIsValid) {
    return { ready: false, reason: '视频时间线时长无效或超过24小时，请重新生成制作时间线。' };
  }

  // A visual clip extending beyond the composition can be silently truncated
  // by the renderer. Do not allow export until the timeline is reconciled.
  const toleranceSeconds = 0.05;
  const outOfRangeClip = validVisualClips.find(clip => {
    const endTime = Number(clip.startTime) + Number(clip.duration);
    return Number(clip.startTime) >= timelineDuration + toleranceSeconds ||
      endTime > timelineDuration + toleranceSeconds;
  });
  if (outOfRangeClip) {
    return {
      ready: false,
      reason: '有画面素材超出了视频总时长，可能导致成片被截断。请重新编排时间线后再导出。'
    };
  }

  // Do not let malformed visual clips hide behind one otherwise valid clip.
  if (validVisualClips.length !== visualClips.length) {
    return {
      ready: false,
      reason: '部分图片或视频片段的时间信息异常，请删除异常片段或重新编排后再导出。'
    };
  }

  const width = Number(composition?.width);
  const height = Number(composition?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) ||
      width < 100 || width > 7680 || height < 100 || height > 7680) {
    return { ready: false, reason: '视频画幅无效，请重新选择画幅并生成。' };
  }
  return { ready: true, reason: '' };
}
