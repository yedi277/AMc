// Windows 文件关联模块
// 通过 HKCU 注册表（无需管理员权限）把常见音频文件关联到本应用：
// - 「打开方式」列表出现 AlgerMusicPlayer
// - 右键菜单出现「用 AlgerMusicPlayer 播放」
// 关联后双击/右键打开音频文件会带文件路径启动应用，直接加入播放并播放。

import { execFile } from 'child_process';
import { app, ipcMain } from 'electron';
import * as path from 'path';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

/** 关联的音频扩展名（与本地音乐扫描支持的格式一致，保证关联即可播） */
const SUPPORTED_EXTS = ['.mp3', '.flac', '.wav', '.ogg', '.m4a', '.aac', '.ape', '.wma', '.opus'] as const;

/** 本应用的 ProgId */
const PROG_ID = 'AlgerMusicPlayer.Audio';
const PROG_ID_DESC = 'AlgerMusicPlayer 音频';
/** 右键菜单动词键名（注册表键，不能用中文） */
const VERB_KEY = 'AlgerMusicPlayerPlay';
/** 右键菜单显示文本 */
const VERB_LABEL = '用 AlgerMusicPlayer 播放';

const HKEY_CLASSES = 'HKCU\\Software\\Classes';

const regPath = (): string =>
  path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');

/** 执行一条 reg 命令；silent=true 时失败不抛（用于清理） */
const regRun = async (args: string[], silent = false): Promise<void> => {
  try {
    await execFileAsync(regPath(), args, { windowsHide: true });
  } catch (error) {
    if (!silent) {
      throw new Error((error as Error)?.message || '注册表操作失败');
    }
  }
};

const openCommandValue = (): string => {
  const exe = app.getPath('exe');
  return `"${exe}" "%1"`;
};

/** 注册关联：ProgId + 各扩展名的 OpenWithProgids + 右键菜单动词 */
export async function registerFileAssociations(): Promise<{ exts: string[] }> {
  const cmd = openCommandValue();

  // 1. ProgId 本体
  await regRun(['add', `${HKEY_CLASSES}\\${PROG_ID}`, '/ve', '/t', 'REG_SZ', '/d', PROG_ID_DESC, '/f']);
  await regRun(['add', `${HKEY_CLASSES}\\${PROG_ID}\\shell\\open\\command`, '/ve', '/t', 'REG_SZ', '/d', cmd, '/f']);

  // 2. 每个扩展名：加入「打开方式」列表 + 右键菜单动词
  for (const ext of SUPPORTED_EXTS) {
    await regRun(['add', `${HKEY_CLASSES}\\${ext}\\OpenWithProgids`, '/v', PROG_ID, '/t', 'REG_SZ', '/d', '', '/f']);
    const verbKey = `${HKEY_CLASSES}\\SystemFileAssociations\\${ext}\\shell\\${VERB_KEY}`;
    await regRun(['add', verbKey, '/ve', '/t', 'REG_SZ', '/d', VERB_LABEL, '/f']);
    await regRun(['add', `${verbKey}\\command`, '/ve', '/t', 'REG_SZ', '/d', cmd, '/f']);
  }

  return { exts: [...SUPPORTED_EXTS] };
}

/** 取消关联：删除写入的所有键（静默清理，键不存在也不报错） */
export async function unregisterFileAssociations(): Promise<{ ok: boolean }> {
  await regRun(['delete', `${HKEY_CLASSES}\\${PROG_ID}`, '/f'], true);
  for (const ext of SUPPORTED_EXTS) {
    await regRun(
      ['delete', `${HKEY_CLASSES}\\${ext}\\OpenWithProgids`, '/v', PROG_ID, '/f'],
      true
    );
    await regRun(
      ['delete', `${HKEY_CLASSES}\\SystemFileAssociations\\${ext}\\shell\\${VERB_KEY}`, '/f'],
      true
    );
  }
  return { ok: true };
}

export function initializeFileAssociations(): void {
  ipcMain.handle('register-file-associations', async () => {
    try {
      return await registerFileAssociations();
    } catch (error: any) {
      console.error('注册文件关联失败:', error);
      return { error: error?.message || '注册失败' };
    }
  });

  ipcMain.handle('unregister-file-associations', async () => {
    try {
      return await unregisterFileAssociations();
    } catch (error: any) {
      console.error('取消文件关联失败:', error);
      return { error: error?.message || '取消失败' };
    }
  });
}
