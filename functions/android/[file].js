// Serves the zurg+rex Android app at zurg.debridmediamanager.com/android/<file>,
// from the R2 bucket zurg's nightly uploads to (zurg scripts/publish-android-r2.sh).
//
// The app is free to download and share: it holds no zurg or rex. Running it
// needs zurg 2.0 sponsor access, because the engine downloads from the private
// sponsor release after a GitHub sign-in inside the app. Only the names below are
// served; the bucket never holds an engine.
const FILES = {
  'zurg-rex-android-arm64-v8a.apk': 'application/vnd.android.package-archive',
  'zurg-rex-android-armeabi-v7a.apk': 'application/vnd.android.package-archive',
  'zurg-rex-android-x86_64.apk': 'application/vnd.android.package-archive',
  'zurg-rex-android-native-source.zip': 'application/zip',
  'version.txt': 'text/plain; charset=utf-8',
};

export async function onRequest({ request, params, env }) {
  const file = params.file;
  if (typeof file !== 'string' || !Object.hasOwn(FILES, file)) {
    return new Response('Not found\n', { status: 404 });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed\n', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  // A Range header lets an interrupted download resume (Downloader, browsers).
  const object = request.method === 'HEAD'
    ? await env.ANDROID.head(file)
    : await env.ANDROID.get(file, { range: request.headers, onlyIf: request.headers });
  if (!object) return new Response('Not found\n', { status: 404 });

  const headers = new Headers({
    'Content-Type': FILES[file],
    ETag: object.httpEtag,
    'Accept-Ranges': 'bytes',
    // The names carry no version and change every night.
    'Cache-Control': file === 'version.txt' ? 'no-cache' : 'public, max-age=300',
  });
  if (file !== 'version.txt') headers.set('Content-Disposition', `attachment; filename="${file}"`);

  if (request.method === 'HEAD') {
    headers.set('Content-Length', String(object.size));
    return new Response(null, { headers });
  }
  if (!('body' in object)) {
    // onlyIf failed: the client already has this ETag.
    return new Response(null, { status: 304, headers });
  }
  if (object.range && request.headers.has('range')) {
    const offset = object.range.offset ?? 0;
    const length = object.range.length ?? object.size - offset;
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
    headers.set('Content-Length', String(length));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set('Content-Length', String(object.size));
  return new Response(object.body, { headers });
}
