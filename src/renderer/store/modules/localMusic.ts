// 本地音乐 Pinia Store
// 管理本地音乐列表、扫描状态和文件夹配置
// 使用 IndexedDB 缓存音乐元数据，localStorage 持久化文件夹路径

import { createDiscreteApi } from 'naive-ui';
import { defineStore } from 'pinia';
import { ref } from 'vue';

import useIndexedDB from '@/hooks/IndexDBHook';
import { isCapacitorNative, IS_SPECIAL_EDITION } from '@/services/offlineDownload';
import type { LocalMusicEntry } from '@/types/localMusic';
import { removeStaleEntries } from '@/utils/localMusicUtils';

const { message } = createDiscreteApi(['message']);

/** IndexedDB store 名称 */
const LOCAL_MUSIC_STORE = 'local_music' as const;

/** IndexedDB 数据类型映射 */
type LocalMusicDBStores = {
  local_music: LocalMusicEntry;
};

/**
 * 使用 filePath 生成唯一 ID
 * 采用简单的字符串 hash 算法，确保同一路径始终生成相同 ID
 * @param filePath 文件绝对路径
 * @returns hash 字符串作为唯一 ID
 */
function generateId(filePath: string): string {
  let hash = 0;
  for (let i = 0; i < filePath.length; i++) {
    const char = filePath.charCodeAt(i);
    hash = ((hash << 5) - hash + char) | 0;
  }
  // 转为正数的十六进制字符串
  return (hash >>> 0).toString(16);
}

/**
 * 判断文件路径是否位于指定文件夹下
 * 兼容尾部带分隔符的文件夹路径与 Windows/Unix 两种分隔符
 * @param filePath 文件绝对路径
 * @param folder 文件夹绝对路径
 * @returns 文件是否在该文件夹（含子目录）下
 */
function isUnderFolder(filePath: string, folder: string): boolean {
  if (!filePath.startsWith(folder)) return false;
  if (folder.endsWith('/') || folder.endsWith('\\')) return true;
  const next = filePath.charAt(folder.length);
  return next === '/' || next === '\\';
}

/**
 * 初始化 IndexedDB 实例
 * 使用 localMusicDB 数据库，包含 local_music 表
 */
async function initLocalMusicDB() {
  return await useIndexedDB<typeof LOCAL_MUSIC_STORE, LocalMusicDBStores>(
    'localMusicDB',
    [{ name: LOCAL_MUSIC_STORE, keyPath: 'id' }],
    1
  );
}

/**
 * 本地音乐管理 Store
 * 负责：文件夹管理、音乐扫描、IndexedDB 缓存、增量更新
 */
export const useLocalMusicStore = defineStore(
  'localMusic',
  () => {
    // ==================== 状态 ====================
    /** 已配置的文件夹路径列表 */
    const folderPaths = ref<string[]>([]);
    /** 被手动屏蔽的文件夹路径列表（屏蔽后扫描跳过、歌曲清除） */
    const blockedFolders = ref<string[]>([]);
    /** 本地音乐列表（从 IndexedDB 加载） */
    const musicList = ref<LocalMusicEntry[]>([]);
    /** 是否正在扫描 */
    const scanning = ref(false);
    /** 已扫描文件数（用于显示进度） */
    const scanProgress = ref(0);
    /** 自定义分组（用户手动维护，歌曲以文件路径归组） */
    const customGroups = ref<{ id: string; name: string; songs: string[] }[]>([]);

    /** IndexedDB 实例（延迟初始化） */
    let db: Awaited<ReturnType<typeof initLocalMusicDB>> | null = null;

    /**
     * 获取 IndexedDB 实例，首次调用时初始化
     */
    async function getDB() {
      if (!db) {
        db = await initLocalMusicDB();
      }
      return db;
    }

    // ==================== 动作 ====================

    /**
     * 添加文件夹路径
     * 如果路径已存在则忽略
     * @param path 文件夹路径
     */
    function addFolder(path: string): void {
      if (!path || folderPaths.value.includes(path)) {
        return;
      }
      folderPaths.value.push(path);
    }

    /**
     * 移除文件夹路径
     * 同时清理该文件夹下、且不再属于任何已配置文件夹的缓存条目，
     * 让"歌曲总数"立即反映当前实际的本地音乐库，而不是历史累计值（#742）
     * @param path 要移除的文件夹路径
     */
    async function removeFolder(path: string): Promise<void> {
      const index = folderPaths.value.indexOf(path);
      if (index === -1) {
        return;
      }
      folderPaths.value.splice(index, 1);

      try {
        const localDB = await getDB();
        const entries = await localDB.getAllData(LOCAL_MUSIC_STORE);
        for (const entry of entries) {
          const stillConfigured = folderPaths.value.some((folder) =>
            isUnderFolder(entry.filePath, folder)
          );
          if (isUnderFolder(entry.filePath, path) && !stillConfigured) {
            await localDB.deleteData(LOCAL_MUSIC_STORE, entry.id);
          }
        }
        musicList.value = await localDB.getAllData(LOCAL_MUSIC_STORE);
      } catch (error) {
        console.error('移除文件夹后清理缓存失败:', error);
      }
    }

    /**
     * 清空本地音乐缓存（没有配置任何文件夹时使用）
     */
    async function clearAllEntries(): Promise<void> {
      try {
        const localDB = await getDB();
        const entries = await localDB.getAllData(LOCAL_MUSIC_STORE);
        for (const entry of entries) {
          await localDB.deleteData(LOCAL_MUSIC_STORE, entry.id);
        }
        musicList.value = [];
      } catch (error) {
        console.error('清空本地音乐缓存失败:', error);
      }
    }

    /**
     * 屏蔽文件夹：扫描时跳过，同时从列表/缓存清除其下所有歌曲
     * @param path 要屏蔽的文件夹路径
     */
    async function blockFolder(path: string): Promise<void> {
      if (path && !blockedFolders.value.includes(path)) {
        blockedFolders.value.push(path);
      }
      try {
        const localDB = await getDB();
        const entries = await localDB.getAllData(LOCAL_MUSIC_STORE);
        for (const entry of entries) {
          if (isUnderFolder(entry.filePath, path)) {
            await localDB.deleteData(LOCAL_MUSIC_STORE, entry.id);
          }
        }
        musicList.value = await localDB.getAllData(LOCAL_MUSIC_STORE);
      } catch (error) {
        console.error('屏蔽文件夹后清理缓存失败:', error);
      }
    }

    /**
     * 解除屏蔽文件夹（下次扫描时恢复收录）
     * @param path 要解除屏蔽的文件夹路径
     */
    function unblockFolder(path: string): void {
      const index = blockedFolders.value.indexOf(path);
      if (index !== -1) {
        blockedFolders.value.splice(index, 1);
      }
    }

    /**
     * 判断文件夹是否被屏蔽（自身或任一上级目录在屏蔽名单中）
     */
    function isBlockedFolder(path: string): boolean {
      return blockedFolders.value.some(
        (blocked) => blocked === path || isUnderFolder(path, blocked)
      );
    }

    /**
     * 扫描所有已配置的文件夹
     * 流程：IPC 扫描文件 → 增量对比 → 解析变更文件元数据 → 存入 IndexedDB → 更新列表
     */
    async function scanFolders(): Promise<void> {
      if (scanning.value) {
        return;
      }

      // 没有配置任何文件夹时，本地音乐库就应该是空的：
      // 直接清空缓存，避免"歌曲总数"永远停留在历史累计值（#742）
      if (folderPaths.value.length === 0) {
        await clearAllEntries();
        return;
      }

      scanning.value = true;
      scanProgress.value = 0;

      try {
        const localDB = await getDB();

        // 加载当前缓存数据用于增量对比
        const cachedEntries = await localDB.getAllData(LOCAL_MUSIC_STORE);
        const cachedMap = new Map<string, LocalMusicEntry>();
        for (const entry of cachedEntries) {
          cachedMap.set(entry.filePath, entry);
        }

        // 磁盘上实际存在的文件路径集合（扫描时收集）
        const diskFilePaths = new Set<string>();
        // 目录枚举失败的文件夹：其下的缓存条目不参与"已删除清理"，
        // 避免移动盘/网络盘暂时不可用时整个文件夹的歌曲被误删（#713）。
        // 注意只收录"枚举失败"，元数据解析/写库失败不算 —— 那时磁盘文件列表已经拿全了，
        // 若一并跳过清理，删掉的歌曲会一直留在列表里（#742）
        const unreadableFolders: string[] = [];

        // ── Capacitor 正常版：MediaStore 全量扫描 ──
        // Android 11+ Scoped Storage 封死了 Directory.ExternalStorage 的文件枚举
        // （readdir 只能列目录、列不了文件，官方文档明确标注不可用），必须走系统
        // 媒体库；专用版（Android 10 传统存储）保留 readdir 通道。
        if (isCapacitorNative && !IS_SPECIAL_EDITION) {
          const { scanAllAudio, buildEntryFromMediaStore, MIN_AUDIO_FILE_SIZE, openStorageSettings } =
            await import('@/services/localMusicCapacitor');
          const result = await scanAllAudio();
          const effectiveFolders = folderPaths.value.filter((fp) => !isBlockedFolder(fp));
          if (!result.granted) {
            message.warning(
              `未获得「音乐和音频」权限${result.error ? `（${result.error}）` : ''}，无法扫描本地音乐；已为你打开系统设置，请开启「音乐和音频」后重新扫描`
            );
            await openStorageSettings();
            unreadableFolders.push(...effectiveFolders);
          } else if (result.error) {
            message.error(`媒体库查询失败: ${result.error}`);
            unreadableFolders.push(...effectiveFolders);
          } else {
            for (const f of result.files) {
              if (!effectiveFolders.some((fp) => isUnderFolder(f.path, fp))) continue;
              // 被屏蔽的文件夹（含子文件夹）不收录
              if (blockedFolders.value.some((b) => isUnderFolder(f.path, b))) continue;
              // 小于 1MB 的铃声/提示音过滤
              if (f.size > 0 && f.size < MIN_AUDIO_FILE_SIZE) continue;
              diskFilePaths.add(f.path);
              scanProgress.value += 1;
              const cached = cachedMap.get(f.path);
              if (!cached || cached.modifiedTime !== f.mtime) {
                const entry = buildEntryFromMediaStore(f);
                await localDB.saveData(LOCAL_MUSIC_STORE, entry);
                cachedMap.set(entry.filePath, entry);
              }
            }
          }
        }

        // 遍历每个文件夹进行扫描（屏蔽的文件夹跳过；正常版 Capacitor 已走 MediaStore）
        for (const folderPath of isCapacitorNative && !IS_SPECIAL_EDITION
          ? []
          : folderPaths.value) {
          if (isBlockedFolder(folderPath)) {
            continue;
          }
          // ── Capacitor 分支（专用版）：渲染进程递归 readdir，文件名解析元数据 ──
          if (isCapacitorNative) {
            const { scanAudioFiles, buildEntryFromPath } = await import(
              '@/services/localMusicCapacitor'
            );
            let scanned;
            try {
              scanned = await scanAudioFiles(folderPath);
            } catch (error) {
              console.error(`扫描文件夹失败: ${folderPath}`, error);
              message.error(
                `扫描失败: ${folderPath}（${error instanceof Error ? error.message : '可能没有存储权限'}）`
              );
              unreadableFolders.push(folderPath);
              continue;
            }
            console.log(`[localMusic] Capacitor 扫描 ${folderPath}: ${scanned.length} 个音频文件`);

            scanProgress.value += scanned.length;
            for (const file of scanned) {
              diskFilePaths.add(file.path);
            }

            // 增量：修改时间没变的文件不重建条目
            for (const file of scanned) {
              const cached = cachedMap.get(file.path);
              if (!cached || cached.modifiedTime !== file.mtime) {
                const entry = buildEntryFromPath(file);
                await localDB.saveData(LOCAL_MUSIC_STORE, entry);
                cachedMap.set(entry.filePath, entry);
              }
            }
            continue;
          }

          // ── Electron 分支：主进程扫描 + 元数据解析 ──
          // 1. 调用 IPC 扫描文件夹，获取文件路径与修改时间
          let files: { path: string; modifiedTime: number }[];
          try {
            const result = await window.api.scanLocalMusicWithStats(folderPath);

            // 检查是否返回错误
            if ((result as any).error) {
              console.error(`扫描文件夹失败: ${folderPath}`, (result as any).error);
              message.error(`扫描失败: ${(result as any).error}`);
              unreadableFolders.push(folderPath);
              continue;
            }
            files = result.files;
          } catch (error) {
            console.error(`扫描文件夹出错: ${folderPath}`, error);
            message.error(`扫描文件夹出错: ${folderPath}`);
            unreadableFolders.push(folderPath);
            continue;
          }

          scanProgress.value += files.length;

          // 记录磁盘上存在的文件
          for (const file of files) {
            diskFilePaths.add(file.path);
          }

          // 2. 增量扫描：基于修改时间筛选需重新解析的文件
          // 老条目（无 coverPath 字段）也视为需要重新解析，让数据自愈到统一格式
          const parseTargets: string[] = [];
          for (const file of files) {
            const cached = cachedMap.get(file.path);
            if (!cached || cached.modifiedTime !== file.modifiedTime || !('coverPath' in cached)) {
              parseTargets.push(file.path);
            }
          }

          // 3. 仅解析新增或变更文件，避免对未变更文件重复解析元数据
          if (parseTargets.length > 0) {
            try {
              const metas = await window.api.parseLocalMusicMetadata(parseTargets);
              for (const meta of metas) {
                const entry: LocalMusicEntry = {
                  ...meta,
                  id: generateId(meta.filePath)
                };
                await localDB.saveData(LOCAL_MUSIC_STORE, entry);
                cachedMap.set(entry.filePath, entry);
              }
            } catch (error) {
              // 解析/写库失败只影响元数据新鲜度，不影响本轮删除判定
              console.error(`解析音乐元数据失败: ${folderPath}`, error);
              message.error(`解析音乐元数据失败: ${folderPath}`);
            }
          }
        }

        /** 判断文件路径是否位于某个目录枚举失败的文件夹下 */
        const isUnderUnreadableFolder = (filePath: string): boolean =>
          unreadableFolders.some((folder) => isUnderFolder(filePath, folder));

        // 4. 清理：从 IndexedDB 移除磁盘上不存在的条目
        //   - 目录枚举失败的文件夹跳过，其文件未被枚举并不代表已删除（#713）
        //   - 不属于任何已配置文件夹的历史残留条目直接删除（#742）
        //   - 外部加入的条目（pinned，如文件关联打开的歌）不受扫描清理影响
        for (const [filePath, entry] of cachedMap) {
          if (diskFilePaths.has(filePath) || isUnderUnreadableFolder(filePath) || entry.pinned) {
            continue;
          }
          await localDB.deleteData(LOCAL_MUSIC_STORE, entry.id);
        }

        // 5. 从 IndexedDB 重新加载完整列表
        musicList.value = await localDB.getAllData(LOCAL_MUSIC_STORE);
        // 弱机上扫描是异步长任务，给用户一个明确的结果反馈（0 首也提示，方便定位
        // 是扫描没跑还是扫到 0 个文件）
        message.info(
          `扫描完成：${musicList.value.length} 首（本次扫描到 ${diskFilePaths.size} 个音频文件）`
        );
      } catch (error) {
        console.error('扫描本地音乐失败:', error);
        message.error('扫描本地音乐失败');
      } finally {
        scanning.value = false;
      }
    }

    /**
     * 从 IndexedDB 缓存加载音乐列表
     * 应用启动时或进入本地音乐页面时调用
     */
    async function loadFromCache(): Promise<void> {
      try {
        const localDB = await getDB();
        musicList.value = await localDB.getAllData(LOCAL_MUSIC_STORE);
      } catch (error) {
        console.error('从缓存加载本地音乐失败:', error);
        // 降级：缓存加载失败时保持空列表，用户可手动触发扫描
        musicList.value = [];
      }
    }

    /**
     * 从本地列表移除单个条目（仅软件层面移除，不删除磁盘文件）（#713）
     * @param id 条目 ID（generateId 生成的 hex 字符串）
     */
    async function removeEntry(id: string): Promise<void> {
      const localDB = await getDB();
      await localDB.deleteData(LOCAL_MUSIC_STORE, id);
      const index = musicList.value.findIndex((entry) => entry.id === id);
      if (index !== -1) {
        musicList.value.splice(index, 1);
      }
    }

    /**
     * 清理缓存：检查文件存在性，移除已不存在的文件条目
     */
    async function clearCache(): Promise<void> {
      try {
        const localDB = await getDB();
        const allEntries = await localDB.getAllData(LOCAL_MUSIC_STORE);

        if (allEntries.length === 0) {
          return;
        }

        // 构建文件存在性映射
        const existsMap: Record<string, boolean> = {};
        const { fileExists } = await import('@/services/localMusicCapacitor');
        for (const entry of allEntries) {
          try {
            if (isCapacitorNative) {
              existsMap[entry.filePath] = await fileExists(entry.filePath);
            } else {
              // 使用已有的 IPC 通道检查文件是否存在
              const exists = await window.electron.ipcRenderer.invoke(
                'check-file-exists',
                entry.filePath
              );
              existsMap[entry.filePath] = exists !== false;
            }
          } catch {
            // 检查失败时假设文件存在，避免误删
            existsMap[entry.filePath] = true;
          }
        }

        // 使用工具函数过滤出仍然存在的条目
        const validEntries = removeStaleEntries(allEntries, existsMap);
        const removedEntries = allEntries.filter(
          (entry) => !validEntries.some((v) => v.id === entry.id)
        );

        // 从 IndexedDB 中删除不存在的条目
        for (const entry of removedEntries) {
          await localDB.deleteData(LOCAL_MUSIC_STORE, entry.id);
        }

        // 更新内存中的列表
        musicList.value = validEntries;
      } catch (error) {
        console.error('清理缓存失败:', error);
      }
    }

    // ==================== 自定义分组 ====================

    /** 新建分组（重名自动加序号），返回分组 id */
    function addCustomGroup(name: string): string {
      const trimmed = (name || '').trim();
      if (!trimmed) return '';
      let finalName = trimmed;
      let seq = 1;
      while (customGroups.value.some((g) => g.name === finalName)) {
        finalName = `${trimmed}(${seq++})`;
      }
      const id = `group-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      customGroups.value.push({ id, name: finalName, songs: [] });
      return id;
    }

    /**
     * 外部加入歌曲（文件关联「用本应用打开」等场景）：
     * 解析元数据 → 写库并标记 pinned（扫描清理不删）→ 自动加入「默认分组」
     * @returns 实际入库的条目列表（已存在的按已存条目返回）
     */
    async function addExternalEntries(metas: Array<Record<string, any>>): Promise<LocalMusicEntry[]> {
      const result: LocalMusicEntry[] = [];
      const localDB = await getDB();

      // 确保「默认分组」存在（被删过则重建）
      const DEFAULT_GROUP_ID = 'group-default';
      let defaultGroup = customGroups.value.find((g) => g.id === DEFAULT_GROUP_ID);
      if (!defaultGroup) {
        defaultGroup = { id: DEFAULT_GROUP_ID, name: '默认分组', songs: [] };
        customGroups.value.push(defaultGroup);
      }

      for (const meta of metas) {
        if (!meta?.filePath) continue;
        const existing = musicList.value.find((entry) => entry.filePath === meta.filePath);
        if (existing) {
          result.push(existing);
        } else {
          const entry: LocalMusicEntry = {
            ...(meta as any),
            id: generateId(meta.filePath),
            pinned: true
          };
          await localDB.saveData(LOCAL_MUSIC_STORE, entry);
          musicList.value.push(entry);
          result.push(entry);
        }
        if (!defaultGroup.songs.includes(meta.filePath)) {
          defaultGroup.songs.push(meta.filePath);
        }
      }
      return result;
    }

    /** 重命名分组 */
    function renameCustomGroup(id: string, name: string): void {
      const trimmed = (name || '').trim();
      if (!trimmed) return;
      const group = customGroups.value.find((g) => g.id === id);
      if (group) group.name = trimmed;
    }

    /** 删除分组（歌曲本身不受影响） */
    function deleteCustomGroup(id: string): void {
      customGroups.value = customGroups.value.filter((g) => g.id !== id);
    }

    /** 整体设置分组包含的歌曲（文件路径列表） */
    function setCustomGroupSongs(id: string, songs: string[]): void {
      const group = customGroups.value.find((g) => g.id === id);
      if (group) group.songs = [...songs];
    }

    /** 歌曲从所有分组移除（本地音乐删除歌曲时同步清理） */
    function removeSongFromGroups(filePath: string): void {
      for (const group of customGroups.value) {
        group.songs = group.songs.filter((p) => p !== filePath);
      }
    }

    return {
      // 状态
      folderPaths,
      blockedFolders,
      musicList,
      scanning,
      scanProgress,
      customGroups,

      // 动作
      addFolder,
      removeFolder,
      blockFolder,
      unblockFolder,
      isBlockedFolder,
      scanFolders,
      loadFromCache,
      removeEntry,
      clearCache,
      addExternalEntries,
      addCustomGroup,
      renameCustomGroup,
      deleteCustomGroup,
      setCustomGroupSongs,
      removeSongFromGroups
    };
  },
  {
    // 持久化配置：仅持久化文件夹路径到 localStorage
    // 音乐列表存储在 IndexedDB 中，不需要 localStorage 持久化
    persist: {
      key: 'local-music-store',
      storage: localStorage,
      pick: ['folderPaths', 'blockedFolders', 'customGroups']
    }
  }
);
