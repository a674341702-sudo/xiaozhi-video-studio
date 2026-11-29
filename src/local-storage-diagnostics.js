function formatMegabytes(bytes) {
  return (bytes / (1024 * 1024)).toFixed(bytes >= 1024 * 1024 * 100 ? 0 : 1);
}

export async function getLocalStorageCapacityWarning(additionalBytes, estimate = null) {
  const required = Number(additionalBytes);
  if (!Number.isFinite(required) || required <= 0) return null;

  let storage = estimate;
  if (!storage && typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      storage = await navigator.storage.estimate();
    } catch (_) {
      storage = null;
    }
  }

  if (!Number.isFinite(storage?.quota) || !Number.isFinite(storage?.usage) ||
      storage.quota < 0 || storage.usage < 0) return null;

  const remaining = Math.max(0, storage.quota - storage.usage);
  // Leave headroom for IndexedDB metadata, browser bookkeeping and estimation
  // error. This is advisory only: browser quotas can change during the write.
  const reserve = Math.max(16 * 1024 * 1024, required * 0.25);
  if (remaining >= required + reserve) return null;

  return '浏览器估算剩余空间约 ' + formatMegabytes(remaining) +
    ' MB，本次项目素材约 ' + formatMegabytes(required) +
    ' MB，另建议预留至少 ' + formatMegabytes(reserve) +
    ' MB。继续导入可能因存储空间不足而失败；建议先导出备份并清理空间。';
}

export async function getLocalStorageFailureMessage(error, estimate = null) {
  let storage = estimate;
  if (!storage && typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      storage = await navigator.storage.estimate();
    } catch (_) {
      storage = null;
    }
  }

  const name = String(error?.name || '');
  const detail = String(error?.message || '');
  const quotaFailure = name === 'QuotaExceededError' ||
    /quota|storage full|disk full|存储空间不足/i.test(detail);

  if (Number.isFinite(storage?.quota) && Number.isFinite(storage?.usage) &&
      storage.quota >= 0 && storage.usage >= 0) {
    const remaining = Math.max(0, storage.quota - storage.usage);
    const estimateText = '浏览器估算剩余空间约 ' + formatMegabytes(remaining) + ' MB';
    if (quotaFailure || remaining < 50 * 1024 * 1024) {
      return '本机存储空间可能不足，' + estimateText + '。请清理手机空间或导出完整项目包后再继续';
    }
    const detailText = detail ? '（' + detail.slice(0, 80) + '）' : '';
    return '浏览器本机存储写入失败' + detailText + '，' + estimateText + '。请检查浏览器存储权限后重试';
  }

  if (quotaFailure) {
    return '本机存储空间可能不足。请清理浏览器网站数据以外的手机空间，或先导出完整项目包并保留原素材';
  }
  return detail.slice(0, 140) || '浏览器存储不可用。请先导出完整项目包并保留原素材';
}
