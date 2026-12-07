import localData from '@/../main/set.json';

import { usePlayHistoryStore } from '@/store/modules/playHistory';
import { useUserStore } from '@/store/modules/user';

/**
 * 通用缓存清理（Electron 与 Web/安卓 WebView 共用）。
 * 从 SystemTab 抽出，供基础设置里的"清理缓存"入口复用。
 */
export const clearAppCache = async (selectedCacheTypes: string[]): Promise<void> => {
  const clearTasks = selectedCacheTypes.map(async (type) => {
    switch (type) {
      case 'history':
        // 与旧版本行为对齐：只清音乐历史，不动 podcast/playlist/album/podcastRadio。
        usePlayHistoryStore().clearMusicHistory();
        break;
      case 'favorite':
        localStorage.removeItem('favoriteList');
        break;
      case 'user':
        useUserStore().handleLogout();
        break;
      case 'settings':
        if (window.electron) {
          window.electron.ipcRenderer.send('set-store-value', 'set', localData);
        }
        localStorage.removeItem('appSettings');
        localStorage.removeItem('theme');
        localStorage.removeItem('lyricData');
        localStorage.removeItem('lyricFontSize');
        break;
      case 'downloads':
        if (window.electron) {
          window.electron.ipcRenderer.send('clear-downloads-history');
        }
        break;
      case 'resources':
        if (window.electron) {
          window.electron.ipcRenderer.send('clear-audio-cache');
          await window.electron.ipcRenderer.invoke('clear-disk-cache', 'music');
        }
        localStorage.removeItem('lyricCache');
        localStorage.removeItem('musicUrlCache');
        // Web 端音频 Blob 缓存（IndexedDB，仅 Web 环境有数据）
        try {
          const { clearAudioCache } = await import('@/services/webAudioCache');
          await clearAudioCache();
        } catch (error) {
          console.error('清除音频缓存失败:', error);
        }
        if (window.caches) {
          try {
            const cache = await window.caches.open('music-images');
            const keys = await cache.keys();
            keys.forEach((key) => cache.delete(key));
          } catch (error) {
            console.error('清除图片缓存失败:', error);
          }
        }
        break;
      case 'lyrics':
        if (window.electron) {
          await window.electron.ipcRenderer.invoke('clear-disk-cache', 'lyrics');
        }
        if (window.api?.invoke) {
          await window.api.invoke('clear-lyrics-cache');
        }
        break;
    }
  });
  await Promise.all(clearTasks);
};
