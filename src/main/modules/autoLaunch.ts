import { app, ipcMain } from 'electron';

import { getSharedStore } from './config';

/** 自启后的启动形态 */
export type AutoLaunchMode = 'normal' | 'hidden' | 'mini';

export const LAUNCH_FLAG_HIDDEN = '--hidden';
export const LAUNCH_FLAG_MINI = '--mini';

/**
 * 从命令行参数解析本次启动形态（自启注册/启动文件夹快捷方式均可带这些参数）：
 * - `--hidden`  静默启动，窗口不显示（仅托盘）
 * - `--mini`    冷启动直接进入迷你播放器
 */
export function getStartModeFromArgv(argv: string[] = process.argv): AutoLaunchMode {
  if (argv?.includes(LAUNCH_FLAG_MINI)) return 'mini';
  if (argv?.includes(LAUNCH_FLAG_HIDDEN)) return 'hidden';
  return 'normal';
}

/** 把当前配置写入系统的登录启动项 */
function applyLoginItem(enabled: boolean, mode: AutoLaunchMode): void {
  if (process.platform === 'darwin') {
    // macOS 不支持自定义 args，隐藏启动用 openAsHidden
    app.setLoginItemSettings({
      openAtLogin: enabled,
      openAsHidden: enabled && mode === 'hidden'
    });
    return;
  }
  const args: string[] = [];
  if (enabled && mode === 'hidden') args.push(LAUNCH_FLAG_HIDDEN);
  if (enabled && mode === 'mini') args.push(LAUNCH_FLAG_MINI);
  app.setLoginItemSettings({ openAtLogin: enabled, args });
}

/**
 * 初始化开机自启模块：
 * - 启动时按配置同步一次登录启动项（修复注册表项被安全软件/手动清理的情况）
 * - 监听配置变化（渲染端 setData → set-store-value）实时应用
 * - 注册 IPC：get-start-mode（渲染端冷启动判断是否进迷你模式）
 */
export function initializeAutoLaunch(): void {
  const store = getSharedStore();

  const applyFromStore = () => {
    try {
      const enabled = store.get('set.autoLaunchEnabled', false) as boolean;
      const mode = (store.get('set.autoLaunchMode', 'normal') as AutoLaunchMode) || 'normal';
      applyLoginItem(enabled, mode);
      if (enabled) {
        console.log(`[autoLaunch] 开机自启已启用，模式: ${mode}`);
      }
    } catch (error) {
      console.error('[autoLaunch] 应用开机自启配置失败:', error);
    }
  };

  applyFromStore();
  store.onDidChange('set.autoLaunchEnabled', applyFromStore);
  store.onDidChange('set.autoLaunchMode', applyFromStore);

  // 本次启动形态（渲染端 onMounted 取用；--mini 需由渲染端发起进入迷你模式）
  ipcMain.handle('get-start-mode', () => getStartModeFromArgv());
}
