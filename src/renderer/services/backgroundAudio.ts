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
 */
export const updateNativeMediaMetadata = (meta: {
  title: string;
  artist: string;
  album: string;
  durationMs?: number;
}): void => {
  if (!isCapacitorNative) return;
  try {
    getPlugin()?.updateMetadata(meta);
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
