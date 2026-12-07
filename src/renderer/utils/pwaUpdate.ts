/**
 * PWA 新版本提示。
 *
 * sw.js 的 install 用 skipWaiting 立即激活新 Service Worker，但已打开的页面
 * 仍运行旧 bundle，用户无从感知更新。这里监听 SW 生命周期：
 * 检测到新 worker「已安装且接管」时，在页面底部弹出提示条，点击刷新生效。
 */

/** 弹出底部提示条（自绘 DOM，不依赖 naive-ui 初始化时序） */
const showUpdateBanner = (t: (key: string) => string) => {
  if (document.getElementById('pwa-update-banner')) return;
  const bar = document.createElement('div');
  bar.id = 'pwa-update-banner';
  bar.style.cssText =
    'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483000;' +
    'display:flex;gap:12px;align-items:center;background:#2080f0;color:#fff;' +
    'padding:10px 16px;border-radius:24px;box-shadow:0 4px 16px rgba(0,0,0,.25);font-size:14px;';
  const text = document.createElement('span');
  text.textContent = t('comp.pwaNewVersion');
  const btn = document.createElement('button');
  btn.textContent = t('comp.pwaRefresh');
  btn.style.cssText =
    'border:none;background:rgba(255,255,255,.25);color:#fff;padding:4px 14px;' +
    'border-radius:16px;cursor:pointer;font-size:14px;';
  btn.onclick = () => location.reload();
  bar.append(text, btn);
  document.body.appendChild(bar);
};

/** 注册 SW 生命周期监听（在 register 成功后调用） */
export const setupPwaUpdateHint = (
  registration: ServiceWorkerRegistration,
  t: (key: string) => string
): void => {
  const onNewWorkerInstalled = (worker: ServiceWorker | null) => {
    // controller 存在说明本页面由旧 SW 控制，新 worker 接管即存在更新
    if (worker && navigator.serviceWorker.controller) showUpdateBanner(t);
  };

  if (registration.waiting) onNewWorkerInstalled(registration.waiting);

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed') onNewWorkerInstalled(installing);
    });
  });
};
