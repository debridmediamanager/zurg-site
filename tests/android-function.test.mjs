// node --test tests/android-function.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequest } from '../functions/android/[file].js';

const objects = {
  'zurg-rex-android-arm64-v8a.apk': 'apk bytes 0123456789',
  'zurg-rex-android-native-source.zip': 'zip bytes',
  'version.txt': '2026.12.10.0000-nightly\n',
  // Never uploaded, but the function must not serve it even if it were there.
  'zurg-engine-android-arm64-v8a.apk': 'engine',
};

// The subset of R2Bucket the function uses: head, and get with a Range header.
const bucket = {
  async head(key) {
    return key in objects ? { size: objects[key].length, httpEtag: `"${key}"` } : null;
  },
  async get(key, { range } = {}) {
    if (!(key in objects)) return null;
    const value = objects[key];
    const header = range?.get?.('range');
    const m = header && /^bytes=(\d+)-(\d*)$/.exec(header);
    const offset = m ? Number(m[1]) : 0;
    const end = m && m[2] ? Number(m[2]) + 1 : value.length;
    return {
      size: value.length, httpEtag: `"${key}"`, body: value.slice(offset, end),
      ...(m ? { range: { offset, length: end - offset } } : {}),
    };
  },
};

const call = (file, init = {}) =>
  onRequest({ request: new Request(`https://zurg.test/android/${file}`, init), params: { file }, env: { ANDROID: bucket } });

test('serves an app APK as a download', async () => {
  const response = await call('zurg-rex-android-arm64-v8a.apk');
  assert.equal(response.status, 200);
  assert.equal(await response.text(), objects['zurg-rex-android-arm64-v8a.apk']);
  assert.equal(response.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="zurg-rex-android-arm64-v8a.apk"');
  assert.equal(response.headers.get('content-length'), String(objects['zurg-rex-android-arm64-v8a.apk'].length));
});

test('an engine or any name outside the list is 404, even when the bucket holds it', async () => {
  for (const file of ['zurg-engine-android-arm64-v8a.apk', 'constructor', '__proto__', '../version.txt']) {
    assert.equal((await call(file)).status, 404, file);
  }
});

test('a listed file the bucket does not hold yet is 404', async () => {
  assert.equal((await call('zurg-rex-android-x86_64.apk')).status, 404);
});

test('a Range request resumes a download', async () => {
  const response = await call('zurg-rex-android-arm64-v8a.apk', { headers: { Range: 'bytes=4-8' } });
  assert.equal(response.status, 206);
  assert.equal(await response.text(), 'bytes');
  assert.equal(response.headers.get('content-range'), `bytes 4-8/${objects['zurg-rex-android-arm64-v8a.apk'].length}`);
});

test('HEAD answers the size with no body, other methods are refused', async () => {
  const head = await call('zurg-rex-android-native-source.zip', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), String(objects['zurg-rex-android-native-source.zip'].length));
  assert.equal(await head.text(), '');
  assert.equal((await call('version.txt', { method: 'POST' })).status, 405);
});

test('version.txt names the nightly and is never cached', async () => {
  const response = await call('version.txt');
  assert.equal(await response.text(), '2026.12.10.0000-nightly\n');
  assert.equal(response.headers.get('cache-control'), 'no-cache');
});
