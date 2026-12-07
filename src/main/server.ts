import { ipcMain } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { getSharedStore } from './modules/config';
import { type Platform, unblockMusic } from './unblockMusic';

// 必须在 import netease-cloud-music-api-alger 之前创建 anonymous_token 文件
// 否则模块加载时 readFileSync 会因文件不存在而崩溃
if (!fs.existsSync(path.resolve(os.tmpdir(), 'anonymous_token'))) {
  fs.writeFileSync(path.resolve(os.tmpdir(), 'anonymous_token'), '', 'utf-8');
}

const store = getSharedStore();

// 设置音乐解析的处理程序
ipcMain.handle('unblock-music', async (_event, id, songData, enabledSources) => {
  try {
    const result = await unblockMusic(id, songData, 1, enabledSources as Platform[]);
    return result;
  } catch (error) {
    console.error('音乐解析失败:', error);
    return { error: (error as Error).message || '未知错误' };
  }
});

/**
 * 检查端口是否可用
 */
function checkPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const net = require('net');
    const tester = net
      .createServer()
      .once('error', () => {
        resolve(false);
      })
      .once('listening', () => {
        tester.close(() => resolve(true));
      })
      .listen(port);
  });
}

let apiServer: { server?: import('http').Server } | null = null;

function isLanApiEnabled(): boolean {
  const settings = store.get('set') as any;
  return !!settings?.lanApiEnabled;
}

async function startMusicApi(): Promise<void> {
  console.log('MUSIC API STARTING...');

  const settings = store.get('set') as any;
  let port = settings?.musicApiPort || 30488;
  const maxRetries = 10;

  // 检查端口是否可用，如果不可用则尝试下一个端口
  for (let i = 0; i < maxRetries; i++) {
    const isAvailable = await checkPortAvailable(port);
    if (isAvailable) {
      break;
    }
    console.log(`端口 ${port} 被占用，尝试切换到端口 ${port + 1}`);
    port++;
  }

  // 如果端口发生变化，保存新端口到配置
  const originalPort = settings?.musicApiPort || 30488;
  if (port !== originalPort) {
    console.log(`端口从 ${originalPort} 切换到 ${port}`);
    store.set('set', { ...settings, musicApiPort: port });
  }

  // 监听地址: 默认仅本机回环；用户在设置里开启「局域网 API」后监听所有网卡
  const host = isLanApiEnabled() ? '0.0.0.0' : '127.0.0.1';

  try {
    const server = require('netease-cloud-music-api-alger/server');
    apiServer = await server.serveNcmApi({
      port,
      host
    });
    console.log(`MUSIC API STARTED on ${host}:${port}`);
  } catch (error) {
    console.error(`MUSIC API 启动失败:`, error);
    throw error;
  }
}

/** 当前 API 服务信息（设置页展示用） */
async function getMusicApiInfo(): Promise<{
  lanApiEnabled: boolean;
  port: number;
  lanAddresses: string[];
}> {
  const settings = store.get('set') as any;
  const port = settings?.musicApiPort || 30488;
  const lanAddresses: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const key of Object.keys(ifaces)) {
    for (const it of ifaces[key] || []) {
      if (it.family === 'IPv4' && !it.internal) {
        lanAddresses.push(`http://${it.address}:${port}`);
      }
    }
  }
  return { lanApiEnabled: isLanApiEnabled(), port, lanAddresses };
}

ipcMain.handle('music-api:get-info', async () => getMusicApiInfo());

ipcMain.handle('music-api:set-lan', async (_event, enabled: boolean) => {
  const settings = store.get('set') as any;
  store.set('set', { ...settings, lanApiEnabled: !!enabled });

  // 动态重启: 关闭现有服务并按新 host 重新监听（端口不变）
  if (apiServer?.server) {
    await new Promise<void>((resolve) => apiServer!.server!.close(() => resolve()));
    apiServer = null;
  }
  await startMusicApi();

  return getMusicApiInfo();
});

export { startMusicApi };
