import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

import { useSettingsStore } from '@/store/modules/settings';
import { isElectron } from '@/utils';

import {
  createDefaultDownloadSettings,
  DOWNLOAD_TASK_STATE,
  type DownloadSettings,
  type DownloadTask
} from '../../../shared/download';
import type {
  OfflineDownloadRecord,
  OfflineTask
} from '../../services/offlineDownload';

const DEFAULT_COVER = '/images/default_cover.png';

function validatePicUrl(url?: string): string {
  if (!url || url === '' || url.startsWith('/')) return DEFAULT_COVER;
  return url.replace(/^http:\/\//, 'https://');
}

export const useDownloadStore = defineStore(
  'download',
  () => {
    const settingsStore = useSettingsStore();
    // ── State ──────────────────────────────────────────────────────────────
    const tasks = ref(new Map<string, DownloadTask>());
    const completedList = ref<any[]>([]);
    const settings = ref<DownloadSettings>(createDefaultDownloadSettings());
    const isLoadingCompleted = ref(false);

    // Track whether IPC listeners have been registered
    let listenersInitialised = false;
    // 合并连续完成事件触发的已下载列表刷新，避免批量下载时高频 IPC（#703）
    let refreshCompletedTimer: ReturnType<typeof setTimeout> | null = null;

    // ── Offline (Capacitor) ─────────────────────────────────────────────────
    /** 已离线下载的歌曲记录（持久化） */
    const offlineList = ref<OfflineDownloadRecord[]>([]);
    /** 离线下载中的任务（内存，不持久化） */
    const offlineTasks = ref<Map<number, OfflineTask>>(new Map());

    // ── Computed ───────────────────────────────────────────────────────────
    const downloadingList = computed(() => {
      const active = [
        DOWNLOAD_TASK_STATE.queued,
        DOWNLOAD_TASK_STATE.downloading,
        DOWNLOAD_TASK_STATE.paused
      ] as string[];
      return [...tasks.value.values()]
        .filter((t) => active.includes(t.state))
        .sort((a, b) => a.createdAt - b.createdAt);
    });

    const downloadingCount = computed(() => downloadingList.value.length);

    /**
     * 失败任务列表。
     * downloadingList 只含排队/下载/暂停三种状态，失败任务不在其中，
     * 下载页因此完全不显示失败任务（"点了没反应、也没进度"，#757）。
     */
    const failedList = computed(() =>
      [...tasks.value.values()]
        .filter((t) => t.state === DOWNLOAD_TASK_STATE.error)
        .sort((a, b) => b.createdAt - a.createdAt)
    );

    const totalProgress = computed(() => {
      const list = downloadingList.value;
      if (list.length === 0) return 0;
      const sum = list.reduce((acc, t) => acc + t.progress, 0);
      return sum / list.length;
    });

    // ── Actions ────────────────────────────────────────────────────────────
    const addDownload = async (songInfo: DownloadTask['songInfo'], url: string, type: string) => {
      if (!isElectron) return;
      const validatedInfo = {
        ...songInfo,
        picUrl: validatePicUrl(songInfo.picUrl)
      };
      const artistNames = validatedInfo.ar?.map((a) => a.name).join(',') ?? '';
      const filename = `${validatedInfo.name} - ${artistNames}`;
      await window.api.downloadAdd({ url, filename, songInfo: validatedInfo, type });
    };

    const batchDownload = async (
      items: Array<{ songInfo: DownloadTask['songInfo']; url: string; type: string }>
    ) => {
      if (!isElectron) return;
      const validatedItems = items.map((item) => {
        const validatedInfo = {
          ...item.songInfo,
          picUrl: validatePicUrl(item.songInfo.picUrl)
        };
        const artistNames = validatedInfo.ar?.map((a) => a.name).join(',') ?? '';
        const filename = `${validatedInfo.name} - ${artistNames}`;
        return { url: item.url, filename, songInfo: validatedInfo, type: item.type };
      });
      await window.api.downloadAddBatch({ items: validatedItems });
    };

    const pauseTask = async (taskId: string) => {
      if (!isElectron) return;
      await window.api.downloadPause(taskId);
    };

    const resumeTask = async (taskId: string) => {
      if (!isElectron) return;
      await window.api.downloadResume(taskId);
    };

    /** 重试失败的任务：主进程 resumeTask 同时接受 paused / error，会重新排队下载 */
    const retryTask = async (taskId: string) => {
      if (!isElectron) return;
      await window.api.downloadResume(taskId);
    };

    const cancelTask = async (taskId: string) => {
      if (!isElectron) return;
      await window.api.downloadCancel(taskId);
      tasks.value.delete(taskId);
    };

    const cancelAll = async () => {
      if (!isElectron) return;
      await window.api.downloadCancelAll();
      tasks.value.clear();
    };

    const updateConcurrency = async (n: number) => {
      if (!isElectron) return;
      const clamped = Math.min(5, Math.max(1, n));
      settings.value = { ...settings.value, maxConcurrent: clamped };
      await window.api.downloadSetConcurrency(clamped);
    };

    const refreshCompleted = async () => {
      if (!isElectron) return;
      isLoadingCompleted.value = true;
      try {
        const list = await window.api.downloadGetCompleted();
        completedList.value = list;
      } finally {
        isLoadingCompleted.value = false;
      }
    };

    const deleteCompleted = async (filePath: string) => {
      if (!isElectron) return;
      await window.api.downloadDeleteCompleted(filePath);
      completedList.value = completedList.value.filter((item) => item.filePath !== filePath);
    };

    const clearCompleted = async () => {
      if (!isElectron) return;
      await window.api.downloadClearCompleted();
      completedList.value = [];
    };

    const loadPersistedQueue = async () => {
      if (!isElectron) return;
      const queue = await window.api.downloadGetQueue();
      tasks.value.clear();
      for (const task of queue) {
        tasks.value.set(task.taskId, task);
      }
    };

    const initListeners = () => {
      if (!isElectron || listenersInitialised) return;
      listenersInitialised = true;

      window.api.onDownloadProgress((event) => {
        const task = tasks.value.get(event.taskId);
        if (task) {
          tasks.value.set(event.taskId, {
            ...task,
            progress: event.progress,
            loaded: event.loaded,
            total: event.total
          });
        }
      });

      window.api.onDownloadStateChange((event) => {
        const { taskId, state, task } = event;
        if (state === DOWNLOAD_TASK_STATE.completed || state === DOWNLOAD_TASK_STATE.cancelled) {
          tasks.value.delete(taskId);
          if (state === DOWNLOAD_TASK_STATE.completed) {
            if (refreshCompletedTimer) clearTimeout(refreshCompletedTimer);
            refreshCompletedTimer = setTimeout(() => {
              refreshCompletedTimer = null;
              refreshCompleted();
            }, 500);
          }
        } else {
          tasks.value.set(taskId, task);
        }
      });

      window.api.onDownloadBatchComplete((_event) => {
        // no-op: main process handles the desktop notification
      });

      window.api.onDownloadRequestUrl(async (event) => {
        try {
          const { getSongUrl } = await import('@/store/modules/player');
          const result = (await getSongUrl(event.songInfo.id, event.songInfo as any, true)) as any;
          const url = typeof result === 'string' ? result : (result?.url ?? '');
          await window.api.downloadProvideUrl(event.taskId, url);
        } catch (err) {
          console.error('[downloadStore] onDownloadRequestUrl failed:', err);
          await window.api.downloadProvideUrl(event.taskId, '');
        }
      });
    };

    const cleanup = () => {
      if (!isElectron) return;
      window.api.removeDownloadListeners();
      listenersInitialised = false;
    };

    // ── Offline (Capacitor) actions ─────────────────────────────────────────
    const findOffline = (songId: number | string) => {
      const numeric = typeof songId === 'string' ? parseInt(songId, 10) : songId;
      return offlineList.value.find((r) => r.id === numeric) || null;
    };

    /**
     * 离线下载一首歌（Capacitor 环境）。
     * opts.asCache=true 时存入 Download/Music/cache（随机推荐缓存）。
     * 开关关闭 / 已存在 / 解析失败时静默或抛错由调用方提示。
     */
    const offlineDownload = async (
      song: any,
      opts?: { asCache?: boolean }
    ): Promise<boolean> => {
      if (typeof window === 'undefined') return false;
      const { isCapacitorNative, offlineDownloadEngine } = await import(
        '../../services/offlineDownload'
      );
      if (!isCapacitorNative) return false;

      const numericId = typeof song.id === 'string' ? parseInt(song.id, 10) : song.id;
      if (!numericId) return false;
      if (findOffline(numericId)) return true; // 已下载

      const { getSongUrl } = await import('@/store/modules/player');
      const musicUrl = (await getSongUrl(numericId, song, true)) as any;
      const raw = typeof musicUrl === 'string' ? musicUrl : (musicUrl?.url ?? '');
      // 离线场景下 getSongUrl 不会命中本地文件（isDownloaded=true 跳过离线命中）
      if (!raw || !/^(https?:|pluginmedia:)/i.test(raw)) {
        throw new Error('getUrlFailed');
      }
      const ext = (typeof musicUrl === 'string' ? '' : (musicUrl?.type ?? '')) || 'mp3';
      const artistNames =
        (song.ar || song.song?.artists)?.map((a: { name: string }) => a.name).join(', ') || '';

      const key = numericId;
      offlineTasks.value.set(key, {
        key: `offline-${numericId}`,
        songId: numericId,
        name: song.name,
        artistNames,
        picUrl: song.picUrl ?? song.al?.picUrl ?? '',
        song,
        state: 'queued',
        progress: 0,
        loaded: 0,
        total: 0
      });

      const unsubscribe = offlineDownloadEngine.onProgress((task) => {
        if (task.songId === numericId) {
          offlineTasks.value.set(key, task);
        }
      });

      try {
        const record = await offlineDownloadEngine.enqueue(
          numericId,
          { name: song.name, artistNames, picUrl: song.picUrl ?? song.al?.picUrl ?? '' },
          raw,
          ext,
          opts?.asCache ? 'cache' : 'download'
        );
        if (record) {
          // 防重（同文件名/同 id）
          offlineList.value = [
            record,
            ...offlineList.value.filter((r) => r.id !== record.id)
          ];
          // 缓存歌曲落盘后执行上限清理（对应桌面端缓存超限自动清理）
          if (opts?.asCache) {
            void enforceCacheLimit().catch(() => undefined);
          }
          return true;
        }
        const failed = offlineTasks.value.get(key);
        throw new Error(failed?.error || 'download failed');
      } finally {
        unsubscribe();
        // completed/error 状态驻留 2 秒后再移除，让 UI 有感知
        setTimeout(() => offlineTasks.value.delete(key), 2500);
      }
    };

    /** 把缓存歌曲挪到正式下载目录（Download/Music/cache → Download/Music） */
    const offlineMoveToDownload = async (record: OfflineDownloadRecord): Promise<boolean> => {
      const { offlineDownloadEngine } = await import('../../services/offlineDownload');
      const moved = await offlineDownloadEngine.moveCacheToDownload(record);
      if (moved) {
        offlineList.value = offlineList.value.map((r) => (r.id === moved.id ? moved : r));
        return true;
      }
      return false;
    };

    /** 按文件名查找离线记录（本地音乐页缓存歌曲匹配用，MediaStore id ≠ 网易 id） */
    const findOfflineByFilename = (filename: string) =>
      offlineList.value.find((r) => r.filename === filename) || null;

    /**
     * LRU 触碰：更新离线记录的最近播放时间并持久化。
     * 安卓端「磁盘缓存 → 清理策略 → 最近最少使用」依赖此字段。
     */
    const touchOffline = (songId: number | string): void => {
      const numeric = typeof songId === 'string' ? parseInt(songId, 10) : songId;
      const record = offlineList.value.find((r) => r.id === numeric);
      if (record) {
        record.lastPlayedAt = Date.now();
      }
    };

    /**
     * 缓存歌曲上限执行（对应桌面端 enforceCacheLimit）：
     * isCache 记录总字节超过 diskCacheMaxSizeMB 时按清理策略
     * （lru: lastPlayedAt 最旧 / fifo: downloadedAt 最旧）逐条删除直到回到上限内。
     * 只清缓存歌曲（isCache=true），正式下载不动。返回本次删除的条数。
     */
    const enforceCacheLimit = async (): Promise<number> => {
      const cacheRecords = offlineList.value.filter((r) => r.isCache);
      if (cacheRecords.length === 0) return 0;

      const maxSizeMB = Math.max(256, Math.floor(Number(settingsStore.setData?.diskCacheMaxSizeMB) || 4096));
      const maxBytes = maxSizeMB * 1024 * 1024;
      const totalBytes = cacheRecords.reduce((sum, r) => sum + (r.size || 0), 0);
      if (totalBytes <= maxBytes) return 0;

      const policy = settingsStore.setData?.diskCacheCleanupPolicy === 'fifo' ? 'fifo' : 'lru';
      const pickTime = (r: OfflineDownloadRecord) =>
        policy === 'fifo' ? r.downloadedAt : r.lastPlayedAt || r.downloadedAt;
      const ordered = [...cacheRecords].sort((a, b) => pickTime(a) - pickTime(b)); // 最旧在前

      let bytes = totalBytes;
      let removed = 0;
      const { offlineDownloadEngine } = await import('../../services/offlineDownload');
      for (const record of ordered) {
        if (bytes <= maxBytes) break;
        if (offlineList.value.length <= 1) break;
        try {
          await offlineDownloadEngine.deleteFile(record.filename);
        } catch {
          /* 文件已不存在也照常移除记录 */
        }
        bytes -= record.size || 0;
        removed++;
      }
      if (removed > 0) {
        const removedIds = new Set(ordered.slice(0, removed).map((r) => r.id));
        offlineList.value = offlineList.value.filter((r) => !removedIds.has(r.id));
        console.log(`[缓存] 超过上限 ${maxSizeMB}MB，已按${policy === 'fifo' ? '先进先出' : '最近最少使用'}清理 ${removed} 首缓存歌曲`);
      }
      return removed;
    };

    /** 把已离线的记录转成可 setPlay 的 SongResult（本地文件播放地址） */
    const getOfflinePlayableSong = async (record: OfflineDownloadRecord): Promise<any> => {
      const { offlineDownloadEngine } = await import('../../services/offlineDownload');
      const playableUrl = await offlineDownloadEngine.getPlayableUrl(record.filename);
      const artists = record.artistNames
        ? record.artistNames.split(',').map((n) => ({ id: 0, name: n.trim() }))
        : [];
      return {
        id: record.id,
        name: record.name,
        ar: artists,
        al: { name: record.name, id: 0, picUrl: record.picUrl, pic: 0, picId: 0 } as any,
        picUrl: record.picUrl,
        playMusicUrl: playableUrl,
        source: 'netease' as const,
        count: 0
      };
    };

    const offlineDelete = async (record: OfflineDownloadRecord) => {
      const { offlineDownloadEngine } = await import('../../services/offlineDownload');
      await offlineDownloadEngine.deleteFile(record.filename);
      offlineList.value = offlineList.value.filter((r) => r.id !== record.id);
    };

    const offlineClear = async () => {
      const { offlineDownloadEngine } = await import('../../services/offlineDownload');
      for (const record of offlineList.value) {
        await offlineDownloadEngine.deleteFile(record.filename);
      }
      offlineList.value = [];
    };

    /** 取消当前离线下载任务 */
    const offlineCancel = (songId: number) => {
      import('../../services/offlineDownload').then(({ offlineDownloadEngine }) => {
        offlineDownloadEngine.cancelCurrent();
        const task = offlineTasks.value.get(songId);
        if (task) {
          offlineTasks.value.set(songId, { ...task, state: 'cancelled' });
        }
        setTimeout(() => offlineTasks.value.delete(songId), 1500);
      });
    };

    return {
      // state
      tasks,
      completedList,
      settings,
      isLoadingCompleted,
      // offline (capacitor)
      offlineList,
      offlineTasks,
      findOffline,
      offlineDownload,
      offlineMoveToDownload,
      findOfflineByFilename,
      getOfflinePlayableSong,
      touchOffline,
      enforceCacheLimit,
      offlineDelete,
      offlineClear,
      offlineCancel,
      // computed
      downloadingList,
      downloadingCount,
      failedList,
      totalProgress,
      // actions
      addDownload,
      batchDownload,
      pauseTask,
      resumeTask,
      retryTask,
      cancelTask,
      cancelAll,
      updateConcurrency,
      refreshCompleted,
      deleteCompleted,
      clearCompleted,
      loadPersistedQueue,
      initListeners,
      cleanup
    };
  },
  {
    persist: {
      key: 'download-settings',
      // WARNING: Do NOT add 'tasks' — Map doesn't serialize with JSON.stringify
      pick: ['settings', 'offlineList']
    }
  }
);
