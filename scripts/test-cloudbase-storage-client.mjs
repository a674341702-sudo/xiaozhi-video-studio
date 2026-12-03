import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  uploadImageToCloudBase,
  resetCloudBaseStorageClientForTests,
  cloudBaseStorageConfig
} from '../src/cloudbase-storage-client.js';

function fakeSdk({ imageUrl = 'https://storage.example.com/signed/image.jpg' } = {}) {
  const calls = [];
  const app = {
    auth() {
      return {
        async getSession() { calls.push('getSession'); return { data: {} }; },
        async signInAnonymously() {
          calls.push('signInAnonymously');
          return { data: { user: { id: 'anonymous-user-1' } } };
        }
      };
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

test('CloudBase image upload signs in anonymously, uploads file and resolves HTTPS URL', async () => {
  resetCloudBaseStorageClientForTests();
  const sdk = fakeSdk();
  const file = { name: 'shop.jpg', type: 'image/jpeg', size: 1024 };
  const result = await uploadImageToCloudBase(file, {
    sdk, now: () => 123, randomId: () => 'abc123'
  });
  assert.equal(result.fileID, 'cloud://env/sn-media/image.jpg');
  assert.equal(result.ownerId, 'anonymous-user-1');
  assert.equal(result.imageUrl, 'https://storage.example.com/signed/image.jpg');
  assert.match(result.cloudPath, /^sn-media\/anonymous-user-1\/123-abc123\.jpg$/);
  assert.ok(sdk.calls.includes('signInAnonymously'));
  assert.ok(sdk.calls.some(call => call.getTempFileURL));
});

test('CloudBase upload rejects non-image and oversized files before SDK initialization', async () => {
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

test('CloudBase upload rejects an insecure returned URL', async () => {
  resetCloudBaseStorageClientForTests();
  const sdk = fakeSdk({ imageUrl: 'http://storage.example.com/image.jpg' });
  await assert.rejects(() => uploadImageToCloudBase(
    { name: 'shop.jpg', type: 'image/jpeg', size: 100 }, { sdk }
  ), /HTTPS/);
});
