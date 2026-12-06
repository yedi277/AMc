/**
 * Web/安卓 WebView 端运行时缓存管理（简化版，对应桌面端磁盘缓存的轻量替代）。
 * 覆盖三类缓存：图片 Cache API（music-images）、歌曲链接缓存、歌词缓存。
 * 文案仅在应用内硬编码中文（用户要求只保留中文）。
 */

const IMAGE_CACHE_NAME = 'music-images';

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

const localStorageBytes = (key: string): number => {
  try {
    const raw = localStorage.getItem(key);
    // UTF-16 每字符 2 字节
    return raw ? raw.length * 2 : 0;
  } catch {
    return 0;
  }
};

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
  const lyricBytes = localStorageBytes('lyricCache');

  return {
    imagesBytes,
    imageCount,
    urlBytes,
    lyricBytes,
    totalBytes: imagesBytes + urlBytes + lyricBytes
  };
};

/** 清理 Web 端运行时缓存（图片 + 链接 + 歌词） */
export const clearWebRuntimeCache = async (): Promise<void> => {
  try {
    if (typeof window !== 'undefined' && window.caches) {
      await window.caches.delete(IMAGE_CACHE_NAME);
    }
  } catch (error) {
    console.warn('[webCache] 清理图片缓存失败:', error);
  }
  try {
    localStorage.removeItem('musicUrlCache');
    localStorage.removeItem('lyricCache');
    // 歌词缓存（与 SystemTab 的 lyrics 类型一致的 Web 通道）
    if (window.api?.invoke) {
      await window.api.invoke('clear-lyrics-cache');
    }
  } catch (error) {
    console.warn('[webCache] 清理歌词/链接缓存失败:', error);
  }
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
