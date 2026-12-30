/* 个人工作台 PWA Service Worker（由 build-www.mjs 生成，不要手改） */
const CACHE = 'wb-pwa-0.9.0-my9lg5lm';
const PRECACHE = ["./app.ico","./assets/css/main.css","./assets/css/mobile.css","./assets/js/lib/aibridge.js","./assets/js/lib/app-update.js","./assets/js/lib/applock.js","./assets/js/lib/attachments.js","./assets/js/lib/autobackup.js","./assets/js/lib/cloud-sync.js","./assets/js/lib/docx.js","./assets/js/lib/fileopen.js","./assets/js/lib/fsa.js","./assets/js/lib/health.js","./assets/js/lib/journal.js","./assets/js/lib/md.js","./assets/js/lib/model.js","./assets/js/lib/notefmt.js","./assets/js/lib/pinui.js","./assets/js/lib/quickcapture.js","./assets/js/lib/quickparse.js","./assets/js/lib/reminder.js","./assets/js/lib/report.js","./assets/js/lib/sharefile.js","./assets/js/lib/shutdown.js","./assets/js/lib/store.js","./assets/js/lib/sync-core.js","./assets/js/lib/templates-config.js","./assets/js/lib/ui.js","./assets/js/lib/vaultcrypto.js","./assets/js/mobile-app.js","./assets/js/mobile-cloud.js","./assets/js/mobile-init.js","./assets/js/mobile-ui.js","./assets/js/mobile-update.js","./assets/js/version.js","./assets/js/views/books.js","./assets/js/views/files.js","./assets/js/views/flashcards.js","./assets/js/views/graph.js","./assets/js/views/habits.js","./assets/js/views/health.js","./assets/js/views/home.js","./assets/js/views/hub.js","./assets/js/views/jots.js","./assets/js/views/ledger.js","./assets/js/views/materials.js","./assets/js/views/mood.js","./assets/js/views/notes.js","./assets/js/views/pcsync.js","./assets/js/views/skills.js","./assets/js/views/stats.js","./assets/js/views/study.js","./assets/js/views/sync.js","./assets/js/views/system.js","./assets/js/views/tasks.js","./assets/js/views/templates.js","./assets/js/views/vault.js","./assets/js/views/workouts.js","./assets/vendor/qrcode.js","./icons/apple-touch-icon.png","./icons/icon-192.png","./icons/icon-512.png","./index.html","./manifest.webmanifest","./update.json","./vendor/jsQR.js","./vendor/qrcode.js"];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* 网络优先、失败读缓存：在线时总能拿到最新文件，离线也能打开（数据都在 localStorage / IndexedDB 里） */
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const idx = await caches.match('./index.html');
        if (idx) return idx;
      }
      throw err;
    }
  })());
});
