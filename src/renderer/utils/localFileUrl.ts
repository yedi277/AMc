// local:// 协议 URL 在不同运行环境的解析工具
//
// Electron：主进程注册了 local:// 协议，audio/img 直接加载，无需转换。
// Capacitor（Android WebView）：没有 local:// 协议，需要把文件路径转成
// WebView 同源的 http://localhost/_capacitor_file_/... 才能被 audio/img 加载。
// 转换是纯字符串处理（Capacitor.convertFileSrc），同步、零 IO。
//
// 持久化层（播放历史、恢复播放）保持 local:// 短引用不变，只在消费点转换，
// 两端共用同一份持久化数据。

import { Capacitor } from '@capacitor/core';

/** Electron 环境（与 utils/index.ts 的 isElectron 同判据，独立声明避免循环依赖） */
const IS_ELECTRON = (window as any).electron !== undefined;

/** 是否运行在 Capacitor 原生 WebView（Android/iOS App） */
const IS_NATIVE = !IS_ELECTRON && Capacitor.isNativePlatform();

/**
 * 把 local:///xxx 转成当前环境可加载的 URL。
 * Electron 返回原样（主进程协议处理）；Capacitor 转成 _capacitor_file_ 地址；其余输入原样返回。
 */
export function resolveLocalUrl(url: string | undefined | null): string {
  if (!url || !url.startsWith('local://')) return url || '';
  if (IS_ELECTRON) {
    // 兼容旧持久化数据：盘符冒号曾被编码成 %3A，Chromium 媒体管线会拒绝该形态，
    // 统一还原成裸冒号（主进程协议处理器两种形态都能解析）
    return url.replace(/^(local:\/\/\/)([a-zA-Z])%3a/i, '$1$2:');
  }
  if (!IS_NATIVE) return url;
  try {
    // local:/// 后是按段 encodeURIComponent 的路径，还原成绝对路径
    const filePath = decodeURIComponent(url.replace('local:///', ''));
    return Capacitor.convertFileSrc(`file://${filePath}`);
  } catch {
    return url;
  }
}
