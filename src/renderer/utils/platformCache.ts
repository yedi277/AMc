/**
 * 三端统一缓存管理入口（对应桌面端 DiskCacheManager 的统计/清理/上限能力）。
 *
 * - Electron：走主进程 IPC（get-disk-cache-stats / clear-disk-cache）；
 * - Capacitor（安卓）：音乐缓存 = Download/Music/cache 缓存歌曲（download store
 *   isCache 记录），歌词缓存 = localStorage lyricCache，上限走 enforceCacheLimit；
 * - Web：音乐缓存 = IndexedDB Blob 缓存（webAudioCache），歌词缓存 = localStorage。
 */

import { isElectron } from '@/utils';

import { formatCacheBytes, getLyricCacheStats } from './webCache';

export type DiskCacheScope = 'all' | 'music' | 'lyrics';

export type PlatformCacheStats = {
  enabled: boolean;
  directory?: string;
  maxSizeMB: number;
  cleanupPolicy: 'lru' | 'fifo';
  totalSizeBytes: number;
  musicSizeBytes: number;
  lyricSizeBytes: number;
  totalFiles: number;
  musicFiles: number;
  lyricFiles: number;
  usage: number;
};

type DesktopStats = PlatformCacheStats & Record<string, unknown>;

/** 安卓是否为 Capacitor 原生环境（独立判据，避开 @/utils 循环导入问题） */
const IS_CAPACITOR_NATIVE = (() => {
  try {
    if (isElectron) return false;
    const cap = (window as any).Capacitor;
    return !!cap?.isNativePlatform?.();
  } catch {
    return false;
  }
})();

// ==================== Web 分支 ====================

const getWebStats = async (): Promise<PlatformCacheStats> => {
  const { getWebCacheRuntimeConfig } = await import('./webCache');
  const { listCachedAudio } = await import('@/services/webAudioCache');
  const config = getWebCacheRuntimeConfig();
  const lyric = getLyricCacheStats();
  const audioList = await listCachedAudio().catch(() => []);
  const musicSizeBytes = audioList.reduce((sum, x) => sum + (x.size || 0), 0);
  const totalSizeBytes = musicSizeBytes + lyric.bytes;
  const maxBytes = config.maxSizeMB * 1024 * 1024;
  return {
    enabled: config.enabled,
    maxSizeMB: config.maxSizeMB,
    cleanupPolicy: config.cleanupPolicy,
    totalSizeBytes,
    musicSizeBytes,
    lyricSizeBytes: lyric.bytes,
    totalFiles: audioList.length + lyric.count,
    musicFiles: audioList.length,
    lyricFiles: lyric.count,
    usage: maxBytes > 0 ? Math.min(1, totalSizeBytes / maxBytes) : 0
  };
};

const clearWebScope = async (scope: DiskCacheScope): Promise<boolean> => {
  try {
    if (scope === 'all' || scope === 'music') {
      const { clearAudioCache } = await import('@/services/webAudioCache');
      await clearAudioCache();
    }
    if (scope === 'all' || scope === 'lyrics') {
      const { clearLyricCacheStorage } = await import('./webCache');
      clearLyricCacheStorage();
      localStorage.removeItem('musicUrlCache');
    }
    if (scope === 'all') {
      const { clearImageAndUrlCache } = await import('./webCache');
      await clearImageAndUrlCache();
    }
    return true;
  } catch (error) {
    console.error('[缓存] 清理失败:', error);
    return false;
  }
};

/** Web 端上限执行：音频 Blob 缓存超限按策略淘汰，至少保留 1 条 */
const enforceWebLimit = async (): Promise<void> => {
  try {
    const { listCachedAudio, deleteCachedAudio } = await import('@/services/webAudioCache');
    const { getWebCacheRuntimeConfig } = await import('./webCache');
    const config = getWebCacheRuntimeConfig();
    const list = await listCachedAudio();
    const maxBytes = config.maxSizeMB * 1024 * 1024;
    let bytes = list.reduce((sum, x) => sum + (x.size || 0), 0);
    if (bytes <= maxBytes) return;
    const pickTime = (x: { createTime: number; lastAccessAt: number }) =>
      config.cleanupPolicy === 'fifo' ? x.createTime : x.lastAccessAt || x.createTime;
    const ordered = [...list].sort((a, b) => pickTime(a) - pickTime(b));
    let remaining = list.length;
    for (const item of ordered) {
      if (bytes <= maxBytes || remaining <= 1) break;
      await deleteCachedAudio(item.songId);
      bytes -= item.size || 0;
      remaining--;
    }
  } catch (error) {
    console.warn('[缓存] 上限清理失败:', error);
  }
};

// ==================== 安卓分支 ====================

const getAndroidStats = async (): Promise<PlatformCacheStats> => {
  const { useDownloadStore } = await import('@/store/modules/download');
  const downloadStore = useDownloadStore();
  const { getWebCacheRuntimeConfig } = await import('./webCache');
  const config = getWebCacheRuntimeConfig();
  const lyric = getLyricCacheStats();
  const cacheRecords = downloadStore.offlineList.filter((r) => r.isCache);
  const musicSizeBytes = cacheRecords.reduce((sum, r) => sum + (r.size || 0), 0);
  const totalSizeBytes = musicSizeBytes + lyric.bytes;
  const maxBytes = config.maxSizeMB * 1024 * 1024;
  return {
    enabled: config.enabled,
    maxSizeMB: config.maxSizeMB,
    cleanupPolicy: config.cleanupPolicy,
    totalSizeBytes,
    musicSizeBytes,
    lyricSizeBytes: lyric.bytes,
    totalFiles: cacheRecords.length + lyric.count,
    musicFiles: cacheRecords.length,
    lyricFiles: lyric.count,
    usage: maxBytes > 0 ? Math.min(1, totalSizeBytes / maxBytes) : 0
  };
};

const clearAndroidScope = async (scope: DiskCacheScope): Promise<boolean> => {
  try {
    if (scope === 'all' || scope === 'music') {
      const { useDownloadStore } = await import('@/store/modules/download');
      const downloadStore = useDownloadStore();
      // 只清缓存歌曲（isCache=true），正式下载不动
      const cacheRecords = downloadStore.offlineList.filter((r) => r.isCache);
      for (const record of cacheRecords) {
        await downloadStore.offlineDelete(record).catch(() => undefined);
      }
    }
    if (scope === 'all' || scope === 'lyrics') {
      const { clearLyricCacheStorage } = await import('./webCache');
      clearLyricCacheStorage();
      localStorage.removeItem('musicUrlCache');
    }
    if (scope === 'all') {
      const { clearImageAndUrlCache } = await import('./webCache');
      await clearImageAndUrlCache();
    }
    return true;
  } catch (error) {
    console.error('[缓存] 清理失败:', error);
    return false;
  }
};

// ==================== 三端统一入口 ====================

/** 缓存统计（三端统一） */
export const getPlatformCacheStats = async (): Promise<PlatformCacheStats> => {
  if (isElectron) {
    const stats = (await window.electron.ipcRenderer.invoke(
      'get-disk-cache-stats'
    )) as DesktopStats;
    return stats;
  }
  if (IS_CAPACITOR_NATIVE) {
    return getAndroidStats();
  }
  return getWebStats();
};

/** 手动按类型清理缓存（三端统一） */
export const clearPlatformCache = async (scope: DiskCacheScope): Promise<boolean> => {
  if (isElectron) {
    return Boolean(await window.electron.ipcRenderer.invoke('clear-disk-cache', scope));
  }
  if (IS_CAPACITOR_NATIVE) {
    return clearAndroidScope(scope);
  }
  return clearWebScope(scope);
};

/** 上限执行（三端统一；Electron 端由主进程在 set-disk-cache-config 内完成） */
export const enforcePlatformCacheLimit = async (): Promise<void> => {
  if (isElectron) return;
  if (IS_CAPACITOR_NATIVE) {
    const { useDownloadStore } = await import('@/store/modules/download');
    await useDownloadStore().enforceCacheLimit().catch(() => undefined);
    return;
  }
  await enforceWebLimit();
};

/** 格式化字节（复用 webCache 实现，方便调用方） */
export { formatCacheBytes };
