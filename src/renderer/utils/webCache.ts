/**
 * Web/安卓 WebView 端运行时缓存管理（对应桌面端磁盘缓存的三端轻量实现）。
 * 覆盖三类缓存：图片 Cache API（music-images）、歌曲链接缓存、歌词缓存。
 * 配置字段与桌面端磁盘缓存共用：enableDiskCache / diskCacheMaxSizeMB / diskCacheCleanupPolicy
 * 文案仅在应用内硬编码中文（用户要求只保留中文）。
 */

import { useSettingsStore } from '@/store/modules/settings';

const IMAGE_CACHE_NAME = 'music-images';

/** 歌词缓存（Web/安卓）：localStorage JSON 对象 { [songId]: { data, time } } */
const LYRIC_CACHE_KEY = 'lyricCache';
/** 歌词缓存最大条数（超出按 time 最旧淘汰） */
const LYRIC_CACHE_MAX_ENTRIES = 300;

export type WebCacheUsage = {
  /** 图片缓存字节数 */
  imagesBytes: number;
  /** 图片缓存条数 */
  imageCount: number;
  /** 歌曲链接缓存字节数（localStorage） */
  urlBytes: number;
  /** 歌词缓存字节数（localStorage） */
  lyricBytes: number;
  /** 总计字节数 */
  totalBytes: number;
};

/** 与桌面端磁盘缓存一致的运行时配置 */
export type WebCacheRuntimeConfig = {
  enabled: boolean;
  maxSizeMB: number;
  cleanupPolicy: 'lru' | 'fifo';
};

const clampMaxSizeMB = (value: unknown): number => {
  const num = Math.floor(Number(value));
  if (!Number.isFinite(num)) return 4096;
  return Math.min(102400, Math.max(256, num));
};

/** 读三端统一的缓存配置（与桌面磁盘缓存同字段，非 Electron 存 appSettings） */
export const getWebCacheRuntimeConfig = (): WebCacheRuntimeConfig => {
  try {
    const setData = useSettingsStore().setData;
    return {
      enabled: setData?.enableDiskCache !== false,
      maxSizeMB: clampMaxSizeMB(setData?.diskCacheMaxSizeMB ?? 4096),
      cleanupPolicy: setData?.diskCacheCleanupPolicy === 'fifo' ? 'fifo' : 'lru'
    };
  } catch {
    return { enabled: true, maxSizeMB: 4096, cleanupPolicy: 'lru' };
  }
};

const localStorageBytes = (key: string): number => {
  try {
    const raw = localStorage.getItem(key);
    // UTF-16 每字符 2 字节
    return raw ? raw.length * 2 : 0;
  } catch {
    return 0;
  }
};

// ==================== 歌词缓存（Web/安卓） ====================

type LyricCacheEntry = { data: unknown; time: number };

const readLyricCache = (): Record<string, LyricCacheEntry> => {
  try {
    const raw = localStorage.getItem(LYRIC_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const writeLyricCache = (cache: Record<string, LyricCacheEntry>): void => {
  try {
    localStorage.setItem(LYRIC_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // 存满：淘汰一半最旧条目后重试一次
    try {
      const entries = Object.entries(cache).sort((a, b) => a[1].time - b[1].time);
      const trimmed = Object.fromEntries(entries.slice(Math.floor(entries.length / 2)));
      localStorage.setItem(LYRIC_CACHE_KEY, JSON.stringify(trimmed));
    } catch {
      /* 彻底失败则放弃缓存 */
    }
  }
};

/** 读取缓存的歌词数据（命中即刷新访问时间；关闭缓存开关时不读） */
export const getCachedLyricWeb = (songId: number): unknown | null => {
  if (!getWebCacheRuntimeConfig().enabled) return null;
  const cache = readLyricCache();
  const entry = cache[String(songId)];
  if (!entry) return null;
  entry.time = Date.now();
  writeLyricCache(cache);
  return entry.data ?? null;
};

/** 写入歌词缓存（关闭缓存开关时不写） */
export const setCachedLyricWeb = (songId: number, data: unknown): void => {
  if (!getWebCacheRuntimeConfig().enabled || !data) return;
  const cache = readLyricCache();
  cache[String(songId)] = { data, time: Date.now() };
  // 超条数上限：按 time 最旧淘汰
  const keys = Object.keys(cache);
  if (keys.length > LYRIC_CACHE_MAX_ENTRIES) {
    const sorted = keys.sort(
      (a, b) => (cache[a]?.time || 0) - (cache[b]?.time || 0)
    );
    for (const key of sorted.slice(0, keys.length - LYRIC_CACHE_MAX_ENTRIES)) {
      delete cache[key];
    }
  }
  writeLyricCache(cache);
};

/** 歌词缓存统计（条数 + 字节） */
export const getLyricCacheStats = (): { count: number; bytes: number } => {
  const cache = readLyricCache();
  return { count: Object.keys(cache).length, bytes: localStorageBytes(LYRIC_CACHE_KEY) };
};

/** 清空歌词缓存 */
export const clearLyricCacheStorage = (): void => {
  try {
    localStorage.removeItem(LYRIC_CACHE_KEY);
  } catch {
    /* 忽略 */
  }
};

// ==================== 图片 / 链接缓存统计 ====================

/** 统计 Web 端缓存占用 */
export const getWebCacheUsage = async (): Promise<WebCacheUsage> => {
  let imagesBytes = 0;
  let imageCount = 0;

  try {
    if (typeof window !== 'undefined' && window.caches) {
      const cache = await window.caches.open(IMAGE_CACHE_NAME);
      const keys = await cache.keys();
      imageCount = keys.length;
      for (const request of keys) {
        try {
          const response = await cache.match(request);
          if (!response) continue;
          const contentLength = Number(response.headers.get('content-length') || 0);
          if (contentLength > 0) {
            imagesBytes += contentLength;
          } else {
            const blob = await response.blob();
            imagesBytes += blob.size;
          }
        } catch {
          // 单条统计失败不影响整体
        }
      }
    }
  } catch (error) {
    console.warn('[webCache] 统计图片缓存失败:', error);
  }

  const urlBytes = localStorageBytes('musicUrlCache');
  const lyricBytes = localStorageBytes(LYRIC_CACHE_KEY);

  return {
    imagesBytes,
    imageCount,
    urlBytes,
    lyricBytes,
    totalBytes: imagesBytes + urlBytes + lyricBytes
  };
};

/** 清理图片 + 歌曲链接缓存（歌词缓存按 scope 单独清理） */
export const clearImageAndUrlCache = async (): Promise<void> => {
  try {
    if (typeof window !== 'undefined' && window.caches) {
      await window.caches.delete(IMAGE_CACHE_NAME);
    }
  } catch (error) {
    console.warn('[webCache] 清理图片缓存失败:', error);
  }
  try {
    localStorage.removeItem('musicUrlCache');
  } catch (error) {
    console.warn('[webCache] 清理链接缓存失败:', error);
  }
};

/** 清理 Web 端运行时缓存（图片 + 链接 + 歌词，保留 IndexedDB 音频缓存由调用方决定） */
export const clearWebRuntimeCache = async (): Promise<void> => {
  await clearImageAndUrlCache();
  clearLyricCacheStorage();
};

/**
 * 达到上限自动清理：超过 limitMB 时清空运行时缓存。
 * 返回是否执行了清理。
 */
export const maybeAutoCleanWebCache = async (
  limitMB: number | undefined,
  enabled: boolean
): Promise<boolean> => {
  if (!enabled || !limitMB || limitMB <= 0) return false;
  try {
    const { totalBytes } = await getWebCacheUsage();
    if (totalBytes > limitMB * 1024 * 1024) {
      await clearWebRuntimeCache();
      return true;
    }
  } catch (error) {
    console.warn('[webCache] 自动清理失败:', error);
  }
  return false;
};

/** 格式化字节数为可读中文文本 */
export const formatCacheBytes = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};
