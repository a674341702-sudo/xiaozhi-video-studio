const DEFAULT_CLOUDBASE_ENV_ID = 'soft-octopus-d2gtilapfb63a731c';
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
let appCache = null;
let authReady = false;
let ownerId = '';

function getExtension(file) {
  const type = String(file?.type || '').toLowerCase();
  return type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
}

function assertImageFile(file) {
  if (!file || typeof file !== 'object' || typeof file.size !== 'number') {
    throw new Error('请选择有效的图片文件');
  }
  if (!ALLOWED_IMAGE_TYPES.has(String(file.type || '').toLowerCase())) {
    throw new Error('云端图生视频目前只接受 JPG、PNG 或 WebP 图片');
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    throw new Error('单张图片大小必须在 1 字节到 20 MB 之间');
  }
}

async function getCloudBaseApp({ sdk, envId = DEFAULT_CLOUDBASE_ENV_ID } = {}) {
  if (appCache && appCache.envId === envId && (!sdk || appCache.sdk === sdk)) {
    return appCache.app;
  }
  let client = sdk;
  if (!client) {
    const loaded = await import('@cloudbase/js-sdk');
    client = loaded.default || loaded;
  }
  if (!client || typeof client.init !== 'function') {
    throw new Error('CloudBase Web SDK 未能正常加载');
  }
  const app = client.init({ env: envId });
  appCache = { envId, sdk: client, app };
  authReady = false;
  ownerId = '';
  return app;
}

async function ensureAnonymousSession(app) {
  const auth = typeof app.auth === 'function' ? app.auth() : app.auth;
  if (!auth || typeof auth.getSession !== 'function' || typeof auth.signInAnonymously !== 'function') {
    throw new Error('CloudBase 身份认证模块不可用');
  }
  if (authReady && ownerId) return { auth, uid: ownerId };
  const current = await auth.getSession();
  if (current?.error) throw new Error(current.error.message || '检查 CloudBase 登录状态失败');
  let user = current?.data?.user || current?.data?.session?.user;
  if (!user) {
    const signed = await auth.signInAnonymously();
    if (signed?.error) {
      const detail = signed.error.message || '匿名登录失败';
      throw new Error(detail.includes('not enabled') || detail.includes('未开启')
        ? 'CloudBase 尚未开启匿名登录，请先在控制台启用'
        : 'CloudBase 匿名登录失败：' + detail);
    }
    user = signed?.data?.user || signed?.data?.session?.user;
  }
  const uid = String(user?.id || user?.uid || '').trim();
  if (!uid) throw new Error('CloudBase 未返回匿名用户标识');
  authReady = true;
  ownerId = uid;
  return { auth, uid };
}

export async function uploadImageToCloudBase(file, {
  sdk,
  envId = DEFAULT_CLOUDBASE_ENV_ID,
  now = Date.now,
  randomId = () => {
    const bytes = new Uint8Array(8);
    globalThis.crypto.getRandomValues(bytes);
    return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  }
} = {}) {
  assertImageFile(file);
  const app = await getCloudBaseApp({ sdk, envId });
  const { uid } = await ensureAnonymousSession(app);
  const cloudPath = 'sn-media/' + uid + '/' + now() + '-' + randomId() + '.' + getExtension(file);
  const uploaded = await app.uploadFile({ cloudPath, filePath: file });
  const fileID = uploaded?.fileID || uploaded?.fileId;
  if (typeof fileID !== 'string' || !fileID.startsWith('cloud://')) {
    throw new Error('CloudBase 图片上传未返回有效文件 ID');
  }
  const links = await app.getTempFileURL({ fileList: [fileID], maxAge: 3600 });
  const item = links?.fileList?.[0];
  const imageUrl = item?.tempFileURL || item?.tempFileUrl || '';
  if (item?.status && item.status !== 0) {
    throw new Error(item.errMsg || '获取 CloudBase 图片访问链接失败');
  }
  let parsed;
  try { parsed = new URL(imageUrl); } catch { throw new Error('CloudBase 未返回有效的图片 HTTPS 链接'); }
  if (parsed.protocol !== 'https:') throw new Error('CloudBase 图片链接必须使用 HTTPS');
  return { fileID, cloudPath, imageUrl: parsed.toString(), ownerId: uid };
}

export function resetCloudBaseStorageClientForTests() {
  appCache = null;
  authReady = false;
  ownerId = '';
}

export const cloudBaseStorageConfig = Object.freeze({
  envId: DEFAULT_CLOUDBASE_ENV_ID,
  maxImageBytes: MAX_IMAGE_BYTES,
  acceptedImageTypes: [...ALLOWED_IMAGE_TYPES]
});
