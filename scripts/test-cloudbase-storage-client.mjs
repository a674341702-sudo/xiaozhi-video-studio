import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  uploadImageToCloudBase,
  resetCloudBaseStorageClientForTests,
  cloudBaseStorageConfig
} from '../src/cloudbase-storage-client.js';

globalThis.window = { XIAOZHI_CONFIG: { cloudBasePublishableKey: 'test-publishable-key' } };

function fakeSdk({ imageUrl = 'https://storage.example.com/signed/image.jpg' } = {}) {
  const calls = [];
  let sessionReads = 0;
  const app = {
    auth: {
      async getSession() {
        calls.push('getSession');
        sessionReads += 1;
        return sessionReads === 1
          ? { data: {} }
          : { data: { session: { access_token: 'test-anon-access-token', user: { id: 'anonymous-user-1' } } } };
      },
      async signInAnonymously() {
        calls.push('signInAnonymously');
        return { data: { user: { id: 'anonymous-user-1' } } };
      }
    },
    storage: {
      from(bucketName) {
        calls.push({ from: bucketName });
        return {
          async upload(path, file, options) {
            calls.push({ upload: path, file, options });
            return { data: { id: path } };
          },
          async createSignedUrl(path, expiresIn) {
            calls.push({ createSignedUrl: path, expiresIn });
            return { data: { fullSignedURL: imageUrl } };
          }
        };
      }
    },
    async uploadFile(args) {
      calls.push({ uploadFile: args.cloudPath, filePath: args.filePath });
      return { fileID: 'cloud://env/sn-media/image.jpg' };
    },
    async getTempFileURL(args) {
      calls.push({ getTempFileURL: args });
      return { fileList: [{ status: 0, tempFileURL: imageUrl }] };
    }
  };
  return { init(args) { calls.push({ init: args }); return app; }, calls };
}

test('CloudBase PG upload signs in anonymously and returns a signed HTTPS URL', async () => {
  resetCloudBaseStorageClientForTests();
  const sdk = fakeSdk();
  const file = { name: 'shop.jpg', type: 'image/jpeg', size: 1024 };
  const result = await uploadImageToCloudBase(file, {
    sdk, mode: 'pg', bucketName: 'sn-media',
    now: () => 123, randomId: () => 'abc123'
  });
  assert.equal(result.fileID, 'sn-media/anonymous-user-1/123-abc123.jpg');
  assert.equal(result.ownerId, 'anonymous-user-1');
  assert.equal(result.imageUrl, 'https://storage.example.com/signed/image.jpg');
  assert.ok(sdk.calls.some(call => call.init?.env === cloudBaseStorageConfig.envId));
  assert.ok(sdk.calls.some(call => call.init?.accessKey === 'test-publishable-key'));
  assert.ok(sdk.calls.includes('signInAnonymously'));
  assert.ok(sdk.calls.some(call => call.from === 'sn-media'));
  assert.ok(sdk.calls.some(call => call.createSignedUrl && call.expiresIn === 3600));
});

test('CloudBase classic upload resolves a temporary HTTPS URL', async () => {
  resetCloudBaseStorageClientForTests();
  const sdk = fakeSdk();
  const result = await uploadImageToCloudBase(
    { name: 'shop.png', type: 'image/png', size: 100 },
    { sdk, mode: 'classic', now: () => 321, randomId: () => 'def456' }
  );
  assert.equal(result.fileID, 'cloud://env/sn-media/image.jpg');
  assert.ok(sdk.calls.some(call => call.uploadFile));
  assert.ok(sdk.calls.some(call => call.getTempFileURL));
});

test('CloudBase upload rejects unsupported and oversized files before SDK initialization', async () => {
  resetCloudBaseStorageClientForTests();
  const sdk = fakeSdk();
  await assert.rejects(() => uploadImageToCloudBase(
    { name: 'clip.mp4', type: 'video/mp4', size: 100 }, { sdk }
  ), /JPG、PNG 或 WebP/);
  await assert.rejects(() => uploadImageToCloudBase(
    { name: 'large.jpg', type: 'image/jpeg', size: cloudBaseStorageConfig.maxImageBytes + 1 }, { sdk }
  ), /20 MB/);
  assert.equal(sdk.calls.length, 0);
});

test('CloudBase upload rejects insecure signed URLs', async () => {
  resetCloudBaseStorageClientForTests();
  const sdk = fakeSdk({ imageUrl: 'http://storage.example.com/image.jpg' });
  await assert.rejects(() => uploadImageToCloudBase(
    { name: 'shop.jpg', type: 'image/jpeg', size: 100 }, { sdk, mode: 'pg' }
  ), /HTTPS/);
});

test('CloudBase browser upload initializes the SDK with a Publishable Key', async () => {
  resetCloudBaseStorageClientForTests();
  const sdk = fakeSdk();
  globalThis.window.XIAOZHI_CONFIG = { cloudBasePublishableKey: 'test-publishable-key' };
  const result = await uploadImageToCloudBase(
    { name: 'shop.jpg', type: 'image/jpeg', size: 100 },
    { sdk, mode: 'pg', now: () => 456, randomId: () => 'no-key' }
  );
  assert.equal(result.ownerId, 'anonymous-user-1');
  assert.ok(sdk.calls.some(call => call.init?.env === cloudBaseStorageConfig.envId));
  assert.ok(sdk.calls.some(call => call.init?.accessKey === 'test-publishable-key'));
  assert.ok(sdk.calls.includes('signInAnonymously'));
});
