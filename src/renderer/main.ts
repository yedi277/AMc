import './index.css';
import '@/assets/css/mobile.css';
import 'animate.css';
import 'remixicon/fonts/remixicon.css';

import { createApp } from 'vue';

import i18n from '@/../i18n/renderer';
import router from '@/router';
import pinia from '@/store';
import { isElectron } from '@/utils';
import { applyEInkMode } from '@/utils/einkMode';
import { maybeAutoCleanWebCache } from '@/utils/webCache';

import App from './App.vue';
import directives from './directive';

// 启动即应用墨水屏模式(设置持久化后每次启动还原), 在挂载前生效避免首帧动画
try {
  const saved = JSON.parse(localStorage.getItem('appSettings') || '{}');
  applyEInkMode(saved.elnkMode === true);
  // Web 端缓存达到上限时启动自动清理一次（异步，不阻塞启动）
  if (!isElectron) {
    maybeAutoCleanWebCache(Number(saved.webCacheLimitMB) || 1024, saved.webCacheAutoClean !== false);
  }
} catch {
  // 忽略
}

// Web 端注册 Service Worker 运行时缓存（#640/#382）。
// 仅纯浏览器环境生效：Electron 与 Capacitor（安卓 APK）均排除，
// APK 内资源随包分发无需缓存，且避免 SW 缓存与离线下载逻辑相互干扰。
const __isCapacitorNative =
  !isElectron && !!(window as any).Capacitor?.isNativePlatform?.();
if (
  !isElectron &&
  !__isCapacitorNative &&
  import.meta.env.PROD &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        // 新 SW 接管页面时提示用户刷新（skipWaiting 已自动激活，差一次 reload）
        import('@/utils/pwaUpdate').then(({ setupPwaUpdateHint }) => {
          setupPwaUpdateHint(registration, (key) => i18n.global.t(key));
        });
      })
      .catch((error) => {
        console.warn('[PWA] Service Worker 注册失败:', error);
      });
  });
}

const app = createApp(App);

// Vue 组件内错误不经过 window.onerror, 桥接到错误浮条(老设备排障必须)
app.config.errorHandler = (err, _instance, info) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error('[Vue错误]', err, info);
  // 良性噪音过滤: 请求被取消(AbortError, 切页面/快速操作时的正常行为)
  if ((err as any)?.name === 'AbortError' || /abort/i.test(msg)) return;
  try {
    (window as any).__showJsError?.('[Vue] ' + msg + ' [' + info + ']');
  } catch {
    // 忽略
  }
};

Object.keys(directives).forEach((key: string) => {
  app.directive(key, directives[key as keyof typeof directives]);
});

app.use(pinia);
app.use(router);
app.use(i18n as any);
app.mount('#app');
