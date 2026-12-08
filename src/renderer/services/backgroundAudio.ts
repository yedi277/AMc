/**
 * 后台播放开关（仅 Capacitor App 环境生效）
 *
 * 原生侧 BackgroundAudioPlugin（MainActivity 注册）启动/停止
 * mediaPlayback 类型前台服务，锁屏后保持 WebView 音频不中断。
 */
import { PluginListenerHandle, registerPlugin } from '@capacitor/core';

import { IS_SPECIAL_EDITION, isCapacitorNative } from './offlineDownload';

/** 原生后台播放插件接口（MainActivity 注册的 @CapacitorPlugin(name="BackgroundAudio")） */
interface BackgroundAudioPluginInterface {
  enable(): Promise<void>;
  disable(): Promise<void>;
  requestBatteryExemption(): Promise<void>;
  /** 推送歌曲信息到原生媒体会话（耳机线控/蓝牙 AVRCP/锁屏控件显示用） */
  updateMetadata(meta: {
    title: string;
    artist: string;
    album: string;
    durationMs?: number;
    /** 封面图 URL：原生侧下载后作为媒体卡大图/通知大图标 */
    artworkUrl?: string;
  }): Promise<void>;
  /** 推送播放状态到原生媒体会话（耳机播放/暂停键按此状态切换） */
  updatePlaybackState(state: {
    playing: boolean;
    positionMs?: number;
    durationMs?: number;
  }): Promise<void>;
  /** 原生媒体控制事件监听（registerPlugin 代理自动提供） */
  addListener(
    eventName: 'mediaControl',
    listenerFunc: (data: unknown) => void
  ): Promise<PluginListenerHandle>;
}

/** 原生媒体控制事件：耳机线控/通知栏按钮回传 */
interface NativeMediaControlEvent {
  action: 'play' | 'pause' | 'next' | 'prev' | 'seek';
  seekTime?: number;
}

/** 插件访问必须走 registerPlugin（window.Capacitor.Plugins 只有调用过它的名字才有值） */
const BackgroundAudio = registerPlugin<BackgroundAudioPluginInterface>('BackgroundAudio');

const getPlugin = (): BackgroundAudioPluginInterface | undefined =>
  isCapacitorNative ? BackgroundAudio : undefined;

export const isBackgroundAudioSupported = (): boolean => getPlugin() !== undefined;

export const enableBackgroundAudio = (): void => {
  try {
    getPlugin()?.enable();
  } catch (error) {
    console.error('开启后台播放失败:', error);
  }
};

export const disableBackgroundAudio = (): void => {
  try {
    getPlugin()?.disable();
  } catch (error) {
    console.error('关闭后台播放失败:', error);
  }
};

/**
 * 请求电池优化豁免（弹系统确认框）：
 * 激进 ROM 锁屏后会冻结 App，前台服务 + 唤醒锁也拦不住，需要加入豁免名单。
 * 已在名单内则不弹窗直接返回。专用版跳过所有权限申请。
 */
export const requestBatteryExemption = (): void => {
  if (IS_SPECIAL_EDITION) return;
  try {
    getPlugin()?.requestBatteryExemption();
  } catch (error) {
    console.error('请求电池优化豁免失败:', error);
  }
};

// ==================== 原生媒体会话集成（正常版与专用版均启用） ====================

/**
 * 推送歌曲信息到原生媒体会话。
 * 调用后：系统媒体通知显示歌曲信息，耳机/蓝牙线控可用。
 * 同时缓存到 localStorage，供「媒体卡片常驻」在下次启动时恢复显示。
 */
export const updateNativeMediaMetadata = (meta: {
  title: string;
  artist: string;
  album: string;
  durationMs?: number;
  artworkUrl?: string;
}): void => {
  if (!isCapacitorNative) return;
  try {
    getPlugin()?.updateMetadata(meta);
    lastMeta = { ...meta };
    saveLastMetaToStorage();
  } catch (error) {
    console.error('推送媒体元数据失败:', error);
  }
};

/**
 * 推送播放状态到原生媒体会话（playing/position/duration）。
 * 首次播放时插件会自动拉起前台服务挂载媒体会话。
 */
export const updateNativeMediaPlaybackState = (state: {
  playing: boolean;
  positionMs?: number;
  durationMs?: number;
}): void => {
  if (!isCapacitorNative) return;
  try {
    lastPlaying = state.playing === true;
    // audio.duration 就绪后时长最准确，回写缓存供常驻恢复使用
    if (lastMeta && state.durationMs && state.durationMs > 0) {
      lastMeta.durationMs = state.durationMs;
      saveLastMetaToStorage();
    }
    getPlugin()?.updatePlaybackState(state);
  } catch (error) {
    console.error('推送媒体播放状态失败:', error);
  }
};

/**
 * 监听原生媒体控制事件（耳机线控/通知栏按钮）。
 * 返回取消监听函数；专用版返回空操作。
 */
export const addNativeMediaControlListener = (
  listener: (event: NativeMediaControlEvent) => void
): (() => void) => {
  if (!isCapacitorNative) return () => {};
  try {
    const handlePromise = BackgroundAudio.addListener('mediaControl', (data: unknown) => {
      const event = data as NativeMediaControlEvent;
      if (event && typeof event.action === 'string') {
        listener(event);
      }
    });
    return () => {
      void handlePromise.then((handle) => handle.remove()).catch(() => {});
    };
  } catch (error) {
    console.error('注册媒体控制监听失败:', error);
    return () => {};
  }
};

// ==================== 媒体卡片常驻（模式 B） ====================

/** 常驻卡片元数据缓存键（localStorage） */
const MEDIA_CARD_META_KEY = 'amp_media_card_meta';

interface MediaCardMeta {
  title: string;
  artist: string;
  album: string;
  durationMs?: number;
  /** 封面 URL：恢复常驻卡时一并下发，避免系统媒体卡显示成空壳 */
  artworkUrl?: string;
}

/** 会话内缓存：最近一次推送的歌曲信息与播放状态 */
let lastMeta: MediaCardMeta | null = null;
let lastPlaying = false;

const saveLastMetaToStorage = (): void => {
  try {
    if (lastMeta && lastMeta.title) {
      localStorage.setItem(MEDIA_CARD_META_KEY, JSON.stringify(lastMeta));
    }
  } catch (error) {
    console.error('缓存媒体卡片元数据失败:', error);
  }
};

const loadLastMetaFromStorage = (): MediaCardMeta | null => {
  try {
    const raw = localStorage.getItem(MEDIA_CARD_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MediaCardMeta;
    if (parsed && typeof parsed.title === 'string' && parsed.title) return parsed;
  } catch (error) {
    console.error('读取媒体卡片元数据失败:', error);
  }
  return null;
};

/**
 * 媒体卡片常驻开关（设置页调用）。
 * 开启：立即拉起服务并按最近歌曲恢复媒体卡（暂停态，可点播放续播）；
 * 关闭：仅在未播放时停掉服务移除卡片（播放中保留，避免打断）。
 */
export const setMediaCardKeepAlive = (enabled: boolean): void => {
  if (!isCapacitorNative) return;
  try {
    if (enabled) {
      const meta = lastMeta || loadLastMetaFromStorage();
      if (meta) {
        enableBackgroundAudio();
        getPlugin()?.updateMetadata({
          title: meta.title,
          artist: meta.artist || '',
          album: meta.album || '',
          durationMs: meta.durationMs,
          artworkUrl: meta.artworkUrl
        });
        getPlugin()?.updatePlaybackState({
          playing: lastPlaying,
          positionMs: 0,
          durationMs: meta.durationMs
        });
      }
      // 无历史歌曲时不拉服务：等首次播放自然出现
    } else if (!lastPlaying) {
      disableBackgroundAudio();
    }
  } catch (error) {
    console.error('切换媒体卡片常驻失败:', error);
  }
};

/**
 * App 启动时恢复常驻媒体卡（AppLayout onMounted 调用）：
 * 开关开启且有历史歌曲时，按上次歌曲恢复媒体卡（暂停态），
 * 系统媒体面板/锁屏控件立即可用，点播放续播当前列表。
 */
export const restoreMediaCardOnStartup = (): void => {
  if (!isCapacitorNative) return;
  try {
    // 直接读 localStorage 持久化的设置（APK 端 setData 落盘在 appSettings），
    // 避免 store → router → views → services 的循环依赖
    const saved = JSON.parse(localStorage.getItem('appSettings') || '{}');
    if (saved?.mediaCardKeepAlive !== true) return;

    const meta = loadLastMetaFromStorage();
    if (!meta) return;

    enableBackgroundAudio();
    getPlugin()?.updateMetadata({
      title: meta.title,
      artist: meta.artist || '',
      album: meta.album || '',
      durationMs: meta.durationMs,
      artworkUrl: meta.artworkUrl
    });
    getPlugin()?.updatePlaybackState({
      playing: false,
      positionMs: 0,
      durationMs: meta.durationMs
    });
  } catch (error) {
    console.error('恢复常驻媒体卡片失败:', error);
  }
};
