/**
 * Web 端音频 Blob 缓存（对应桌面端磁盘缓存 / 安卓端缓存歌曲的轻量实现）。
 *
 * - Blob 存 IndexedDB（musicDB.music_audio_cache，key = 歌曲 id）；
 * - 轻量索引存 localStorage（web-audio-cache-index），列表秒开、不加载 Blob；
 * - 播放链路（getSongUrl）命中后直接用本地 Blob 播放，离线也可播；
 * - 播放拿到在线直链后后台拉取音频入库（fetch 受 CORS 限制时静默跳过）；
 * - 容量控制：超出上限按索引顺序（最旧优先）淘汰。
 *
 * 仅 Web 端使用：Electron 有主进程磁盘缓存，Capacitor（安卓）有原生
 * 缓存歌曲（Download/Music/cache），都不走这里。
 */

import { musicDB } from '@/services/musicDB';
import { getWebCacheRuntimeConfig } from '@/utils/webCache';

const INDEX_KEY = 'web-audio-cache-index';

/** 条目数硬上限（防索引膨胀；字节上限从设置读取，默认 4096MB） */
const MAX_ENTRIES = 100;

/** 单曲上限 80MB（超过视为异常内容不入库） */
const MAX_SONG_BYTES = 80 * 1024 * 1024;
/** 小于 100KB 视为非音频（错误页等）不入库 */
const MIN_SONG_BYTES = 100 * 1024;

export type WebCachedAudioMeta = {
  key: string;
  songId: number;
  source: string;
  title: string;
  artist: string;
  size: number;
  format: string;
  createTime: number;
  lastAccessAt: number;
};

type IndexedAudioRecord = WebCachedAudioMeta & { id: number; blob: Blob };

const readIndex = (): WebCachedAudioMeta[] => {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

const writeIndex = (list: WebCachedAudioMeta[]): void => {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify(list.slice(0, MAX_ENTRIES)));
  } catch {
    /* 存满时忽略，Blob 仍在 IndexedDB 中 */
  }
};

const touchIndex = (meta: WebCachedAudioMeta): void => {
  const list = readIndex().filter((x) => x.songId !== meta.songId);
  list.unshift(meta);
  writeIndex(list);
};

const removeFromIndex = (songId: number): void => {
  writeIndex(readIndex().filter((x) => x.songId !== songId));
};

const saveData = (...args: any[]) => (musicDB as any).saveData(...args);
const getData = (...args: any[]) => (musicDB as any).getData(...args);
const deleteData = (...args: any[]) => (musicDB as any).deleteData(...args);

/** 环境是否支持（无 IndexedDB / Blob 时全部静默跳过） */
const supported = typeof window !== 'undefined' && typeof Blob !== 'undefined';

/** 缓存开关是否打开（对应桌面端磁盘缓存开关，关闭时不读不写） */
export const isWebAudioCacheEnabled = (): boolean => {
  return getWebCacheRuntimeConfig().enabled;
};

/** 从在线直链后台缓存音频（CORS 失败静默跳过，不影响播放） */
export const cacheAudioFromUrl = async (
  url: string,
  meta: { songId: number; source: string; title: string; artist: string }
): Promise<void> => {
  if (!supported || !url || !/^https?:\/\//i.test(url)) return;
  if (!isWebAudioCacheEnabled()) return; // 缓存开关关闭：不缓存
  const songId = Number(meta.songId);
  if (!Number.isFinite(songId) || songId <= 0) return;
  if (readIndex().some((x) => x.songId === songId)) return; // 已缓存

  try {
    const res = await fetch(url);
    if (!res.ok) return;
    const blob = await res.blob();
    if (blob.size < MIN_SONG_BYTES || blob.size > MAX_SONG_BYTES) return;
    const type = blob.type || res.headers.get('content-type') || '';
    if (type && !/audio|octet-stream|video/i.test(type) && blob.size < MIN_SONG_BYTES * 100) {
      return; // 非 audio 且不大，多半是错误页
    }
    const format = (type.split('/').pop() || 'mp3').replace(/[^a-z0-9]/gi, '') || 'mp3';
    const record: IndexedAudioRecord = {
      id: songId,
      songId,
      source: meta.source || '',
      title: meta.title || '',
      artist: meta.artist || '',
      blob,
      size: blob.size,
      format,
      createTime: Date.now(),
      lastAccessAt: Date.now()
    };
    await saveData('music_audio_cache', record);
    touchIndex({
      key: `web-${songId}`,
      songId,
      source: record.source,
      title: record.title,
      artist: record.artist,
      size: record.size,
      format,
      createTime: record.createTime,
      lastAccessAt: record.lastAccessAt
    });
    await trimCache();
  } catch {
    /* CORS / 网络失败：静默跳过，播放不受影响 */
  }
};

/** 超限时按清理策略删除（lru: lastAccessAt 最旧 / fifo: createTime 最旧），至少保留 1 条 */
const trimCache = async (): Promise<void> => {
  const config = getWebCacheRuntimeConfig();
  const maxBytes = config.maxSizeMB * 1024 * 1024;
  let list = readIndex();
  const totalBytes = list.reduce((sum, x) => sum + (x.size || 0), 0);
  if (list.length <= MAX_ENTRIES && totalBytes <= maxBytes) return;

  const pickTime = (x: WebCachedAudioMeta) =>
    config.cleanupPolicy === 'fifo' ? x.createTime : x.lastAccessAt || x.createTime;
  const ordered = [...list].sort((a, b) => pickTime(a) - pickTime(b)); // 最旧在前

  let bytes = totalBytes;
  const removed = new Set<number>();
  while (list.length - removed.size > 1 && ordered.length > 0) {
    const needTrim = list.length - removed.size > MAX_ENTRIES || bytes > maxBytes;
    if (!needTrim) break;
    const victim = ordered.shift()!;
    await deleteData('music_audio_cache', victim.songId).catch(() => undefined);
    removed.add(victim.songId);
    bytes -= victim.size || 0;
  }
  if (removed.size > 0) {
    list = list.filter((x) => !removed.has(x.songId));
    writeIndex(list);
  }
};

/** 取可播放的 Blob URL（命中即视为最近访问，刷新索引顺序） */
export const getAudioCachePlayableUrl = async (songId: number): Promise<string | null> => {
  if (!supported) return null;
  try {
    const record = (await getData('music_audio_cache', Number(songId))) as IndexedAudioRecord;
    if (!record?.blob) {
      // 索引残留但 Blob 不在（被浏览器清理等）：移除索引
      if (readIndex().some((x) => x.songId === Number(songId))) {
        removeFromIndex(Number(songId));
      }
      return null;
    }
    const list = readIndex();
    const hit = list.find((x) => x.songId === Number(songId));
    if (hit) {
      hit.lastAccessAt = Date.now();
      touchIndex(hit);
    }
    return URL.createObjectURL(record.blob);
  } catch {
    return null;
  }
};

/** 缓存歌曲列表（轻量，不加载 Blob），最近访问优先 */
export const listCachedAudio = async (): Promise<WebCachedAudioMeta[]> => {
  const list = readIndex();
  return list.map(({ ...meta }) => meta);
};

/** 取原始 Blob（Web 端「下载」保存用）；命中即刷新访问时间 */
export const getAudioCacheBlob = async (songId: number): Promise<Blob | null> => {
  if (!supported) return null;
  try {
    const record = (await getData('music_audio_cache', Number(songId))) as IndexedAudioRecord;
    if (!record?.blob) return null;
    const list = readIndex();
    const hit = list.find((x) => x.songId === Number(songId));
    if (hit) {
      hit.lastAccessAt = Date.now();
      touchIndex(hit);
    }
    return record.blob;
  } catch {
    return null;
  }
};

/** 删除单条缓存 */
export const deleteCachedAudio = async (songId: number): Promise<void> => {
  removeFromIndex(Number(songId));
  await deleteData('music_audio_cache', Number(songId)).catch(() => undefined);
};

/** 清空音频 Blob 缓存 */
export const clearAudioCache = async (): Promise<void> => {
  try {
    localStorage.removeItem(INDEX_KEY);
    const all = (await (musicDB as any).getAllData('music_audio_cache')) as IndexedAudioRecord[];
    await Promise.all(all.map((r) => deleteData('music_audio_cache', r.songId)));
  } catch {
    /* 忽略 */
  }
};
