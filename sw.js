// アプリ本体をキャッシュして、オフラインでも起動できるようにする。
const CACHE = 'chordstage-v33';
const FILES = ['./', 'index.html', 'auth.html', 'css/style.css', 'css/m3.css', 'css/expressive.css', 'css/metal.css', 'js/app.js', 'js/parser.js', 'js/db.js', 'js/drive.js', 'js/sync.js', 'js/sites.js', 'js/repertoire.js', 'js/chordai.js', 'js/designs.js', 'js/score.js', 'js/scoreedit.js', 'js/glyphs.js', 'chordai-edit.html', ...['abcjs-audio.css', 'abcjs-basic-min.js', 'diff_match_patch.js', 'wavesurfer.min.js'].map((f) => 'vendor/' + f),
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/chordai.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// ネットワーク優先(更新を反映)、失敗時はキャッシュ
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then((r) => {
      const copy = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html')))
  );
});
