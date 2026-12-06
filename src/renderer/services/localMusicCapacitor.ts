/**
 * 本地音乐扫描服务（Capacitor / Android WebView 环境）
 *
 * 桌面 Electron 的本地音乐走主进程 IPC（scanLocalMusicWithStats / parseLocalMusicMetadata，
 * 见 localMusic store），App 端没有主进程，这里补一条纯渲染进程实现：
 *   Filesystem.readdir 递归枚举 → 过滤音频扩展名 → FileInfo 自带 size/mtime → 构建条目。
 *
 * 元数据策略：没有主进程的音乐解析器，标题/艺术家从文件名解析（"歌手 - 歌名"），
 * 专辑/时长/封面/歌词留空 —— 时长由 audio 元素在播放时自行拿到，功能完整。
 *
 * 权限：Android 需要 READ_EXTERNAL_STORAGE（清单已声明）+ 运行时申请；
 * Android 10（目标机型）配 requestLegacyExternalStorage 可全量读共享存储。
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';

import { IS_SPECIAL_EDITION } from '@/services/offlineDownload';
import { SUPPORTED_AUDIO_FORMATS } from '@/types/localMusic';
import type { LocalMusicEntry } from '@/types/localMusic';

/** 原生存储权限插件接口（MainActivity 注册的 @CapacitorPlugin(name="StoragePermission")） */
interface StoragePermissionPluginInterface {
  check(): Promise<{ granted: boolean }>;
  request(): Promise<{ granted: boolean; reason?: string }>;
  openSettings(): Promise<void>;
}

/** 原生媒体库扫描插件接口（@CapacitorPlugin(name="LocalMusicScanner")） */
interface LocalMusicScannerPluginInterface {
  scanAudio(): Promise<{ granted: boolean; error?: string; files: MediaStoreAudioFile[] }>;
}

/**
 * Capacitor 插件访问唯一正规方式是 registerPlugin()（桥接层按插件名路由）。
 * 注意：window.Capacitor.Plugins 初始为空对象，只有调用过 registerPlugin 的名字
 * 才会出现在上面——原生侧注册不会自动填充，直接查该对象拿到的是 undefined。
 */
const StoragePermission = registerPlugin<StoragePermissionPluginInterface>('StoragePermission');
const LocalMusicScanner = registerPlugin<LocalMusicScannerPluginInterface>('LocalMusicScanner');

/** Android 共享存储根目录 */
export const STORAGE_ROOT = '/storage/emulated/0';

/**
 * 音频文件最小体积阈值（1MB）：
 * 小于该值的文件视为非正常音频（几秒的铃声/提示音等），扫描时直接忽略。
 */
export const MIN_AUDIO_FILE_SIZE = 1024 * 1024;

/** Android 运行时存储权限（原生 StoragePermission 插件按 API 级别申请正确权限） */
export type StoragePermissionResult = {
  granted: boolean;
  /** 未授权时的原因说明（用于提示用户下一步怎么办） */
  reason?: string;
};

/** 原生插件是否可用（仅 Android；web/Electron 上 registerPlugin 返回的 web 实现无意义） */
const isNativeStoragePermissionAvailable = (): boolean =>
  Capacitor.getPlatform() === 'android' && StoragePermission.request !== undefined;

export async function ensureStoragePermission(): Promise<StoragePermissionResult> {
  // 专用版：跳过权限申请，直接按已授权处理（设备 ROM 预授权 / 传统存储模式）
  if (IS_SPECIAL_EDITION) return { granted: true };
  if (!isNativeStoragePermissionAvailable()) {
    return { granted: false, reason: '权限组件不可用' };
  }
  try {
    const res = await StoragePermission.request();
    if (res?.granted === true) return { granted: true };
    return {
      granted: false,
      reason: res?.reason || '系统未授予「音乐和音频」权限'
    };
  } catch (error) {
    return { granted: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

/** 打开系统设置中本应用的详情页（权限被永久拒绝时引导用户手动开启） */
export async function openStorageSettings(): Promise<void> {
  try {
    if (isNativeStoragePermissionAvailable()) {
      await StoragePermission.openSettings();
    }
  } catch (error) {
    console.error('打开系统设置失败:', error);
  }
}

/** 绝对路径 → ExternalStorage 相对路径（readdir 的 path 参数不接受前导 /） */
function toRelative(absPath: string): string {
  const p = absPath.replace(/\/+$/, '');
  if (p === STORAGE_ROOT) return '';
  if (p.startsWith(`${STORAGE_ROOT}/`)) return p.slice(STORAGE_ROOT.length + 1);
  // 非 /storage/emulated/0 开头（如 /sdcard）：按原样去掉前导 / 交给系统解析
  return p.replace(/^\/+/, '');
}

function joinPath(dir: string, name: string): string {
  return `${dir.replace(/\/+$/, '')}/${name}`;
}

function isSupportedAudio(name: string): boolean {
  const lower = name.toLowerCase();
  return (SUPPORTED_AUDIO_FORMATS as readonly string[]).some((ext) => lower.endsWith(ext));
}

/** 列出某目录下的子目录（文件夹选择器用） */
export async function listSubDirectories(
  absPath: string
): Promise<Array<{ name: string; path: string }>> {
  const result = await Filesystem.readdir({
    directory: Directory.ExternalStorage,
    path: toRelative(absPath)
  });
  return result.files
    .filter((f) => f.type === 'directory' && !f.name.startsWith('.'))
    .map((f) => ({ name: f.name, path: joinPath(absPath, f.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

export type ScannedAudioFile = {
  path: string;
  size: number;
  mtime: number;
};

/** 系统媒体库（MediaStore）返回的音频条目（含真实元数据） */
export type MediaStoreAudioFile = {
  path: string;
  size: number;
  mtime: number;
  /** 毫秒 */
  duration: number;
  title: string | null;
  artist: string | null;
  album: string | null;
};

export type MediaStoreScanResult = {
  granted: boolean;
  error?: string;
  files: MediaStoreAudioFile[];
};

/**
 * 全量扫描本地音频（仅正常版调用，专用版走 readdir 通道）。
 *
 * Android 11+ Scoped Storage 封死了 Directory.ExternalStorage 的文件枚举
 * （readdir 只能列目录、列不了文件，官方文档明确标注不可用），
 * MediaStore 是读取其它应用音频的唯一正规通道，需 READ_MEDIA_AUDIO 授权。
 */
export async function scanAllAudio(): Promise<MediaStoreScanResult> {
  if (Capacitor.getPlatform() !== 'android') {
    return { granted: false, error: '非 Android 环境', files: [] };
  }
  try {
    const res = await LocalMusicScanner.scanAudio();
    return {
      granted: res?.granted === true,
      error: res?.error,
      files: Array.isArray(res?.files) ? res.files : []
    };
  } catch (error) {
    return {
      granted: false,
      error: error instanceof Error ? error.message : String(error),
      files: []
    };
  }
}

/**
 * 扫描目录下的音频文件（只扫所选文件夹 + 它的一级子文件夹）
 * FileInfo 自带 size/mtime，无需逐个 stat；
 * 小于 MIN_AUDIO_FILE_SIZE 的文件（铃声/提示音）直接忽略。
 * 目录枚举失败（权限/不存在）抛错，由调用方提示。
 */
export async function scanAudioFiles(absPath: string): Promise<ScannedAudioFile[]> {
  const files: ScannedAudioFile[] = [];

  const walk = async (dir: string, depth: number): Promise<void> => {
    const result = await Filesystem.readdir({
      directory: Directory.ExternalStorage,
      path: toRelative(dir)
    });
    const subDirs: string[] = [];
    for (const f of result.files) {
      if (f.name.startsWith('.')) continue;
      if (f.type === 'directory') {
        // 只递归到一级子文件夹
        if (depth === 0) {
          subDirs.push(f.name);
        }
        continue;
      }
      if (!isSupportedAudio(f.name)) continue;
      // 小文件过滤（铃声/提示音）：仅在 size 可信（>0）时生效。
      // 无权限时 FUSE 返回 size=0，此时不能把所有文件都当成小文件过滤掉
      const size = typeof f.size === 'number' ? f.size : 0;
      if (size > 0 && size < MIN_AUDIO_FILE_SIZE) continue;
      files.push({
        path: joinPath(dir, f.name),
        size,
        mtime: f.mtime ?? 0
      });
    }
    if (depth === 0) {
      for (const name of subDirs) {
        try {
          await walk(joinPath(dir, name), depth + 1);
        } catch {
          /* 子目录枚举失败（权限等）跳过，不影响其它目录 */
        }
      }
    }
  };

  await walk(absPath, 0);
  return files;
}

/**
 * 从文件路径构建本地音乐条目（文件名解析元数据的降级方案）
 * 文件名格式优先解析「歌手 - 歌名」；其余字段留空，播放时由 audio 元素补时长。
 */
export function buildEntryFromPath(file: ScannedAudioFile): LocalMusicEntry {
  const filename = file.path.split('/').pop() || file.path;
  const dotIndex = filename.lastIndexOf('.');
  const baseName = dotIndex > 0 ? filename.slice(0, dotIndex) : filename;

  let title = baseName;
  let artist = '未知艺术家';
  const dashIndex = baseName.indexOf(' - ');
  if (dashIndex > 0) {
    const candidateArtist = baseName.slice(0, dashIndex).trim();
    const candidateTitle = baseName.slice(dashIndex + 3).trim();
    if (candidateArtist && candidateTitle) {
      artist = candidateArtist;
      title = candidateTitle;
    }
  }

  let hash = 0;
  for (let i = 0; i < file.path.length; i++) {
    hash = ((hash << 5) - hash + file.path.charCodeAt(i)) | 0;
  }

  return {
    id: (hash >>> 0).toString(16),
    filePath: file.path,
    title,
    artist,
    album: '未知专辑',
    duration: 0,
    coverPath: null,
    lyrics: null,
    fileSize: file.size,
    modifiedTime: file.mtime
  };
}

/**
 * 从系统媒体库条目构建本地音乐条目：
 * 标题/艺术家/专辑/时长用 MediaStore 的真实元数据，
 * 缺失时（或 "<unknown>" 占位时）回退到文件名解析。
 */
export function buildEntryFromMediaStore(file: MediaStoreAudioFile): LocalMusicEntry {
  const fallback = buildEntryFromPath({ path: file.path, size: file.size, mtime: file.mtime });
  const isUnknown = (v: string | null) => !v || v === '<unknown>';
  return {
    ...fallback,
    title: !isUnknown(file.title) ? (file.title as string) : fallback.title,
    artist: !isUnknown(file.artist) ? (file.artist as string) : fallback.artist,
    album: !isUnknown(file.album) ? (file.album as string) : fallback.album,
    duration: Math.max(0, Math.round(file.duration || 0))
  };
}

/** 检查文件是否存在（播放前校验用） */
export async function fileExists(absPath: string): Promise<boolean> {
  try {
    await Filesystem.stat({ directory: Directory.ExternalStorage, path: toRelative(absPath) });
    return true;
  } catch {
    return false;
  }
}
