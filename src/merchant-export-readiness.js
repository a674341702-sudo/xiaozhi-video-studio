/**
 * Guard the merchant workflow's export action against empty or audio/text-only timelines.
 * The general editor can still export its own compositions through the main toolbar.
 */
export function getMerchantExportReadiness(composition) {
  const clips = Array.isArray(composition?.clips) ? composition.clips : [];
  const hasVisual = clips.some(clip => {
    if (!['image', 'video'].includes(clip?.type)) return false;
    const startTime = Number(clip.startTime);
    const duration = Number(clip.duration);
    const endTime = startTime + duration;
    return Number.isFinite(startTime) && startTime >= 0 && startTime <= 86400 &&
      Number.isFinite(duration) && duration > 0 && duration <= 86400 &&
      Number.isFinite(endTime) && endTime <= 86400;
  });
  if (!hasVisual) {
    return { ready: false, reason: '还没有可导出的视频画面。请先上传照片或视频，并点击“确认后自动编排”。' };
  }
  if (!(Number.isFinite(Number(composition?.duration)) && Number(composition.duration) > 0)) {
    return { ready: false, reason: '视频时间线时长无效，请重新生成制作时间线。' };
  }
  const width = Number(composition?.width);
  const height = Number(composition?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) ||
      width < 100 || width > 7680 || height < 100 || height > 7680) {
    return { ready: false, reason: '视频画幅无效，请重新选择画幅并生成。' };
  }
  return { ready: true, reason: '' };
}
