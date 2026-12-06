// Service Worker 运行时缓存（Web 部署用，Capacitor/Electron 不走此路径）。
//
// 策略：
// - 导航请求（HTML 文档）：network-first —— 入口永远走网络，保证发新版后用户能拿到新页面；
//   网络失败（弱网/离线）时回退缓存，至少能打开。
// - 带内容哈希的构建产物（/assets/*、/lx-sources/*）：cache-first —— 文件名含 hash，
//   内容永不变化，命中即秒开；新 HTML 引用新 hash 文件会自动进缓存。
// - 其他同源静态文件（favicon.ico、icon-512.png、manifest.json、sw 自身不拦）：stale-while-revalidate
//   —— 先回缓存保证速度，同时后台更新，下次生效。
// - 跨域请求（API wyy.527733.xyz、统计脚本等）：一律不拦截，保持浏览器默认行为。
// - 缓存版本：改 VERSION 即全量失效重建；activate 时清理所有旧版本缓存。
// - 容量控制：静态缓存超过 120 条时按最旧淘汰，避免无限膨胀（浏览器配额溢出前主动瘦身）。

const VERSION = '2026-12-07-1';
const ASSET_CACHE = `alger-assets-${VERSION}`; // hash 产物：cache-first
const PAGE_CACHE = `alger-pages-${VERSION}`; // HTML 导航：network-first 的回退
const STATIC_CACHE = `alger-static-${VERSION}`; // 无 hash 静态：stale-while-revalidate

/** 静态缓存条目上限（activate 清空重建后重新累计） */
const STATIC_CACHE_MAX = 120;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // 清理所有旧版本缓存（VERSION 变更后全量失效）
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => n.startsWith('alger-') && n !== ASSET_CACHE && n !== PAGE_CACHE && n !== STATIC_CACHE)
          .map((n) => caches.delete(n))
      );
      await self.clients.claim();
    })()
  );
});

/** 判断是否为带内容哈希的构建产物路径（vite 产物文件名带 hash，内容不可变） */
function isHashedAsset(url) {
  return (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/lx-sources/')
  );
}

/** 无 hash 但允许 stale-while-revalidate 的静态文件 */
function isStaticFile(url) {
  return (
    url.pathname === '/favicon.ico' ||
    url.pathname.startsWith('/icon-512') ||
    url.pathname === '/apple-touch-icon.png' ||
    url.pathname === '/manifest.json'
  );
}

/** 静态缓存按插入顺序淘汰最旧条目（caches.keys() 返回插入顺序） */
async function trimStaticCache() {
  const cache = await caches.open(STATIC_CACHE);
  const keys = await cache.keys();
  if (keys.length <= STATIC_CACHE_MAX) return;
  for (const key of keys.slice(0, keys.length - STATIC_CACHE_MAX)) {
    await cache.delete(key);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API/跨域：不拦截
  if (url.pathname === '/sw.js') return; // SW 自身：始终网络最新

  // 1. HTML 导航：network-first
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(PAGE_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(req)
            .then((hit) => hit || caches.match(new Request('/')))
            .then((hit) => hit || new Response('离线且无缓存', { status: 503 }))
        )
    );
    return;
  }

  // 2. hash 产物：cache-first
  if (isHashedAsset(url)) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(ASSET_CACHE).then((c) => c.put(req, copy));
            }
            return res;
          })
      )
    );
    return;
  }

  // 3. 无 hash 静态：stale-while-revalidate
  if (isStaticFile(url)) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        const network = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              cache.put(req, res.clone());
              trimStaticCache();
            }
            return res;
          })
          .catch(() => hit);
        return hit || network;
      })
    );
    return;
  }

  // 4. 其余同源请求（如无 hash 的图片等）：network-first，失败回退缓存
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then((c) => {
            c.put(req, copy);
            trimStaticCache();
          });
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || Promise.reject(new Error('offline'))))
  );
});
