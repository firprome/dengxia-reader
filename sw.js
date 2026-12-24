// 灯下 · Service Worker：缓存应用外壳，离线也能打开阅读器
// 数据（GitHub API / 本机 /api）不在这里缓存——那边由页面自己存一份离线缓存。
const CACHE = 'dengxia-shell-v13';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './marked.min.js',
  './mammoth.browser.min.js',
  // 外壳拆成了样式和脚本（Phase 2 · P2-1），离线也要能取到，缺一个页面就起不来
  './css/base.css',
  './css/reading.css',
  './css/panels.css',
  './js/main.js',
  './js/core.js',
  './js/data.js',
  './js/store.js',
  './js/library.js',
  './js/render.js',
  './js/comments.js',
  './js/search.js',
  './js/settings.js',
  './js/home.js',
  './js/events.js',
  './js/boot.js',
  './js/platform.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // GitHub API 等跨域请求不拦
  if (url.pathname.indexOf('/api/') >= 0) return;   // 本机服务接口不缓存
  // 页面本身（导航请求）网络优先：在线时总拿到最新外壳；断网再用缓存
  const isDoc = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  if (isDoc) {
    e.respondWith(
      fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match(req, { ignoreSearch: true }))
    );
    return;
  }
  // 其余外壳：先给缓存（秒开），同时后台更新（下次生效）
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      const net = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
