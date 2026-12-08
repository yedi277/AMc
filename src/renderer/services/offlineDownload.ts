/**
 * 离线下载引擎（Capacitor / Android WebView 环境）
 *
 * 桌面 Electron 的下载走主进程 downloadManager（见 shared/download.ts），
 * 这里为 Capacitor 环境补一条纯渲染进程实现：
 *   getSongUrl 拿直链 → fetch 流式读取 → 分块 base64 → Filesystem appendFile
 *
 * 设计要点：
 * - 分块落盘：整文件 base64 一次性写会让 30MB+ 的 flac 变成 40MB+ 字符串，容易 OOM；
 *   appendFile 按 3 字节对齐的 carry 缓冲拼接，内存占用恒定。
 * - 存储目录 Directory.External（Android/data/<pkg>/files/offline-music/）：
 *   无需存储权限，卸载 App 才会清除，文件管理器可见。
 * - 播放：Filesystem.getUri 拿 file:// 后经 Capacitor.convertFileSrc 转成
 *   WebView 同源的 http://localhost/_capacitor_file_/...，audio 标签可直接加载。
 * - 同一时刻只允许一个下载任务（顺序队列），避免并发写与进度条混乱。
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';

// 注意：本模块被 menu store / download store 等模块依赖，处于循环导入环上。
// 顶层【禁止】访问 '@/utils' 导出的绑定（isElectron 等）——环上求值顺序不保证，
// 会触发 "Cannot access 'isElectron' before initialization"（TDZ）。
// 这里用独立判据（与 utils/index.ts 同逻辑），不再从 '@/utils' 导入。
const IS_ELECTRON = (window as any).electron !== undefined;

/** 是否为 Capacitor 原生环境（Android/iOS App 内 WebView） */
export const isCapacitorNative = !IS_ELECTRON && Capacitor.isNativePlatform();

/**
 * 专用版构建标记（ADDR_ECHO=1 构建注入 __ADDR_ECHO__）。
 * 专用版跳过所有运行时权限申请（存储/电池优化等），按已授权处理。
 */
declare const __ADDR_ECHO__: boolean;
export const IS_SPECIAL_EDITION =
  typeof __ADDR_ECHO__ !== 'undefined' ? __ADDR_ECHO__ === true : false;

export type OfflineDownloadRecord = {
  /** 网易云歌曲 id（数字），保证与在线播放链路互通 */
  id: number;
  name: string;
  artistNames: string;
  picUrl: string;
  /** 实际落盘文件名（含扩展名），目录内唯一 */
  filename: string;
  ext: string;
  size: number;
  downloadedAt: number;
  /** 缓存歌曲（随机推荐缓存，存 Download/Music/cache）；false/缺省 = 正式下载 */
  isCache?: boolean;
  /** 最近播放时间（LRU 清理策略用；缺省回退 downloadedAt） */
  lastPlayedAt?: number;
};

export type OfflineTaskState = 'queued' | 'downloading' | 'completed' | 'error' | 'cancelled';

export type OfflineTask = {
  key: string;
  songId: number;
  name: string;
  artistNames: string;
  picUrl: string;
  /** 原始歌曲数据，用于失败重试（内存引用，不持久化） */
  song?: any;
  state: OfflineTaskState;
  progress: number;
  loaded: number;
  total: number;
  error?: string;
};

/** 下载写入候选（按优先级）：公共下载目录 Download/Music —— 用户可见 */
const DOWNLOAD_DIR_CANDIDATES: Array<{ directory: Directory; base: string }> = [
  { directory: Directory.ExternalStorage, base: 'Download/Music' },
  { directory: Directory.External, base: 'Download/Music' }
];

/** 推荐缓存写入候选：Download/Music/cache —— 缓存歌曲与正式下载分目录 */
const CACHE_DIR_CANDIDATES: Array<{ directory: Directory; base: string }> = [
  { directory: Directory.ExternalStorage, base: 'Download/Music/cache' },
  { directory: Directory.External, base: 'Download/Music/cache' }
];

/** 播放/删除搜索候选（按顺序探测）：新目录 → 旧版本目录（兼容历史下载记录） */
const MUSIC_DIR_CANDIDATES: Array<{ directory: Directory; base: string }> = [
  ...DOWNLOAD_DIR_CANDIDATES,
  ...CACHE_DIR_CANDIDATES,
  { directory: Directory.ExternalStorage, base: 'Download/AlgerMusic' },
  { directory: Directory.External, base: 'Download/AlgerMusic' },
  { directory: Directory.External, base: 'offline-music' }
];

/** 下载模式：正式下载 → Download/Music；推荐缓存 → Download/Music/cache */
export type OfflineDownloadMode = 'download' | 'cache';

/** 各模式本次会话实际使用的候选下标（下载成功后锁定） */
const preferredDirIndex: Record<OfflineDownloadMode, number> = { download: 0, cache: 0 };

/** Android 运行时存储权限（Capacitor Filesystem 插件 publicStorage） */
async function ensureStoragePermission(): Promise<boolean> {
  if (!isCapacitorNative || Capacitor.getPlatform() !== 'android') return true;
  try {
    const status = await Filesystem.requestPermissions();
    return status.publicStorage === 'granted';
  } catch {
    return false;
  }
}

/** 文件名里的非法字符（Android 文件系统） */
function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** Array Uint8Array → base64（按 0x8000 分段避免 apply 栈溢出） */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(i, i + CHUNK)) as unknown as number[]
    );
  }
  return btoa(binary);
}

type ProgressCb = (task: OfflineTask) => void;

class OfflineDownloadEngine {
  private running = false;
  private abortController: AbortController | null = null;
  private queue: Array<{
    task: OfflineTask;
    url: string;
    ext: string;
    mode: OfflineDownloadMode;
    resolve: (record: OfflineDownloadRecord | null) => void;
  }> = [];
  private listeners = new Set<ProgressCb>();

  onProgress(cb: ProgressCb): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(task: OfflineTask) {
    this.listeners.forEach((cb) => cb({ ...task }));
  }

  /** 外部读取任务快照（用于恢复 UI 状态） */
  currentTask(): OfflineTask | null {
    return this.queue.length > 0 ? { ...this.queue[0].task } : null;
  }

  /**
   * 入队一首歌。返回最终记录；失败/重复返回 null（错误信息在 task.error 里）。
   * 调用方负责先把任务以 queued 状态登记进 store。
   * mode: 'download'（正式下载）| 'cache'（随机推荐缓存）。
   */
  enqueue(
    songId: number,
    meta: { name: string; artistNames: string; picUrl: string },
    url: string,
    ext: string,
    mode: OfflineDownloadMode = 'download'
  ): Promise<OfflineDownloadRecord | null> {
    return new Promise((resolve) => {
      this.queue.push({
        task: {
          key: `offline-${songId}`,
          songId,
          ...meta,
          state: 'queued',
          progress: 0,
          loaded: 0,
          total: 0
        },
        url,
        ext,
        mode,
        resolve
      });
      void this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    const next = this.queue[0];
    if (!next) return;
    this.running = true;
    this.abortController = new AbortController();
    try {
      next.task.state = 'downloading';
      this.emit(next.task);
      const record = await this.run(next.task, next.url, next.ext, next.mode);
      next.resolve(record);
    } catch (error) {
      const aborted =
        (error instanceof DOMException && error.name === 'AbortError') ||
        (error as any)?.name === 'AbortError';
      next.task.state = aborted ? 'cancelled' : 'error';
      next.task.error = aborted ? undefined : error instanceof Error ? error.message : String(error);
      this.emit(next.task);
      next.resolve(null);
    } finally {
      this.queue.shift();
      this.running = false;
      this.abortController = null;
      // 完成任务短驻 2 秒让 UI 看到 completed，然后继续下一个
      setTimeout(() => void this.pump(), 2000);
    }
  }

  /** 取消当前下载任务（队列中的后续任务继续） */
  cancelCurrent(): void {
    this.abortController?.abort();
  }

  private async run(
    task: OfflineTask,
    url: string,
    ext: string,
    mode: OfflineDownloadMode
  ): Promise<OfflineDownloadRecord> {
    const filename = `${sanitizeFilename(
      `${task.name} - ${task.artistNames || '未知艺术家'}`
    )}.${ext}`;

    // 下载前确保存储权限（Android 运行时权限；非原生环境直接通过）
    await ensureStoragePermission();

    // 按模式选写入候选（正式下载 / 推荐缓存），预探测可写目录
    const writeCandidates = mode === 'cache' ? CACHE_DIR_CANDIDATES : DOWNLOAD_DIR_CANDIDATES;
    const dir = await this.resolveWritableDir(writeCandidates, mode);

    // 同名旧文件先删（重下场景），按候选顺序清理
    for (const candidate of MUSIC_DIR_CANDIDATES) {
      try {
        await Filesystem.deleteFile({ directory: candidate.directory, path: `${candidate.base}/${filename}` });
      } catch {
        /* 文件不存在忽略 */
      }
    }

    const res = await fetch(url, {
      redirect: 'follow',
      signal: this.abortController?.signal
    });
    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status}`);
    }
    task.total = Number(res.headers.get('content-length') || 0);

    const reader = res.body.getReader();
    // base64 必须按 3 字节对齐追加：carry 保留 3 字节对齐后的余数
    let carry: Uint8Array = new Uint8Array(0);
    let loaded = 0;
    let first = true;

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.length === 0) continue;
      loaded += value.length;
      task.loaded = loaded;
      if (task.total > 0) {
        task.progress = Math.min(99.5, (loaded / task.total) * 100);
      }
      this.emit(task);

      // 合并 carry + 当前块
      const merged = new Uint8Array(carry.length + value.length);
      merged.set(carry, 0);
      merged.set(value, carry.length);
      const aligned = merged.length - (merged.length % 3);
      if (aligned === 0) {
        carry = merged;
        continue;
      }
      const b64 = bytesToBase64(merged.subarray(0, aligned));
      carry = merged.subarray(aligned);

      if (first) {
        // 不传 encoding → 插件把 data 按 base64 解码为二进制写入
        await Filesystem.writeFile({
          directory: dir.directory,
          path: `${dir.base}/${filename}`,
          data: b64
        });
        first = false;
      } else {
        await Filesystem.appendFile({
          directory: dir.directory,
          path: `${dir.base}/${filename}`,
          data: b64
        });
      }
    }

    // 收尾 carry
    if (carry.length > 0) {
      const b64 = bytesToBase64(carry);
      if (first) {
        await Filesystem.writeFile({
          directory: dir.directory,
          path: `${dir.base}/${filename}`,
          data: b64
        });
        first = false;
      } else {
        await Filesystem.appendFile({
          directory: dir.directory,
          path: `${dir.base}/${filename}`,
          data: b64
        });
      }
    }

    if (first) {
      throw new Error('empty content');
    }

    const stat = await Filesystem.stat({
      directory: dir.directory,
      path: `${dir.base}/${filename}`
    });

    task.state = 'completed';
    task.progress = 100;
    task.loaded = stat.size;
    task.total = stat.size;
    this.emit(task);

    return {
      id: task.songId,
      name: task.name,
      artistNames: task.artistNames,
      picUrl: task.picUrl,
      filename,
      ext,
      size: stat.size,
      downloadedAt: Date.now(),
      isCache: mode === 'cache'
    };
  }

  /** 拿到 WebView 可直接加载的播放地址（http://localhost/_capacitor_file_/...）。
   * 记录里只存文件名：按候选目录顺序探测（新公共目录 → App 专属目录 → 旧版 offline-music）。
   * 注意：Filesystem v6 的 getUri 不校验文件存在（直接 Uri.fromFile），
   * 必须先 stat 确认文件在，否则缓存歌曲（Download/Music/cache 子目录）会被
   * 第一个候选 Download/Music 的"假命中"拦住，返回 404 地址导致播放失败。 */
  async getPlayableUrl(filename: string): Promise<string> {
    for (const candidate of MUSIC_DIR_CANDIDATES) {
      try {
        await Filesystem.stat({
          directory: candidate.directory,
          path: `${candidate.base}/${filename}`
        });
        const uri = await Filesystem.getUri({
          directory: candidate.directory,
          path: `${candidate.base}/${filename}`
        });
        return Capacitor.convertFileSrc(uri.uri);
      } catch {
        /* 该候选目录里没有，试下一个 */
      }
    }
    throw new Error(`offline file not found: ${filename}`);
  }

  async deleteFile(filename: string): Promise<void> {
    for (const candidate of MUSIC_DIR_CANDIDATES) {
      try {
        await Filesystem.deleteFile({
          directory: candidate.directory,
          path: `${candidate.base}/${filename}`
        });
        return;
      } catch {
        /* 该候选目录里没有，试下一个 */
      }
    }
  }

  /** 探针锁定可写目录：按候选顺序写一个临时文件，成功即锁定 */
  private async resolveWritableDir(
    candidates: Array<{ directory: Directory; base: string }>,
    mode: OfflineDownloadMode
  ): Promise<{ directory: Directory; base: string }> {
    const start = Math.min(preferredDirIndex[mode], candidates.length - 1);
    for (let i = start; i < candidates.length; i++) {
      const candidate = candidates[i];
      try {
        await Filesystem.mkdir({
          directory: candidate.directory,
          path: candidate.base,
          recursive: true
        }).catch(() => undefined);
        await Filesystem.writeFile({
          directory: candidate.directory,
          path: `${candidate.base}/.probe`,
          data: 'ok'
        });
        await Filesystem.deleteFile({
          directory: candidate.directory,
          path: `${candidate.base}/.probe`
        }).catch(() => undefined);
        preferredDirIndex[mode] = i;
        return candidate;
      } catch {
        /* 不可写（公共目录权限被拒等），试下一个候选 */
      }
    }
    throw new Error('没有可用的下载目录（存储权限被拒绝）');
  }

  /**
   * 把缓存歌曲挪到正式下载目录（Download/Music/cache → Download/Music）。
   * 优先 rename（同卷原子操作），失败降级为 读→写→删。
   * 返回更新后的记录（isCache=false）；文件找不到返回 null。
   */
  async moveCacheToDownload(
    record: OfflineDownloadRecord
  ): Promise<OfflineDownloadRecord | null> {
    // 在缓存候选里定位文件（getUri 不校验存在性，先 stat 确认）
    for (const from of CACHE_DIR_CANDIDATES) {
      try {
        await Filesystem.stat({
          directory: from.directory,
          path: `${from.base}/${record.filename}`
        });
      } catch {
        continue; // 该候选目录里没有，试下一个
      }
      // 找到了，尝试挪到下载候选
      for (const to of DOWNLOAD_DIR_CANDIDATES) {
        try {
          await Filesystem.mkdir({
            directory: to.directory,
            path: to.base,
            recursive: true
          }).catch(() => undefined);
          await Filesystem.rename({
            from: `${from.base}/${record.filename}`,
            to: `${to.base}/${record.filename}`,
            directory: from.directory,
            toDirectory: to.directory
          });
          return { ...record, isCache: false };
        } catch {
          // rename 失败降级：读 → 写 → 删
          try {
            const data = await Filesystem.readFile({
              directory: from.directory,
              path: `${from.base}/${record.filename}`
            });
            await Filesystem.writeFile({
              directory: to.directory,
              path: `${to.base}/${record.filename}`,
              data: (data as any).data
            });
            await Filesystem.deleteFile({
              directory: from.directory,
              path: `${from.base}/${record.filename}`
            }).catch(() => undefined);
            return { ...record, isCache: false };
          } catch {
            /* 试下一个下载候选 */
          }
        }
      }
      return null; // 找到文件但挪动失败
    }
    return null;
  }
}

export const offlineDownloadEngine = new OfflineDownloadEngine();
