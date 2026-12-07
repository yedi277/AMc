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

let apiServers: import('http').Server[] = [];

function isLanApiEnabled(): boolean {
  const settings = store.get('set') as any;
  return !!settings?.lanApiEnabled;
}

/** 选中的网卡地址列表（空 = 全部网卡，含 IPv6） */
function getSelectedAdapters(): string[] {
  const settings = store.get('set') as any;
  const arr = settings?.lanApiAdapters;
  return Array.isArray(arr) ? arr.filter((a: unknown) => typeof a === 'string' && a) : [];
}

/** 枚举本机网卡（供设置页选择） */
function listAdapters(): { name: string; address: string; family: 'IPv4' | 'IPv6' }[] {
  const result: { name: string; address: string; family: 'IPv4' | 'IPv6' }[] = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const it of ifaces[name] || []) {
      if (it.internal) continue;
      const family = String(it.family).toUpperCase().includes('6') ? 'IPv6' : 'IPv4';
      result.push({ name, address: it.address, family });
    }
  }
  return result;
}

/** 解析本次应监听的地址列表 */
function resolveHosts(): string[] {
  if (!isLanApiEnabled()) return ['127.0.0.1'];
  const selected = getSelectedAdapters();
  if (!selected.length) return ['::']; // 双栈: 同时覆盖 IPv4 与 IPv6 全部网卡
  return selected;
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

  const hosts = resolveHosts();
  const server = require('netease-cloud-music-api-alger/server');

  for (const host of hosts) {
    try {
      const inst = await server.serveNcmApi({ port, host });
      if (inst?.server) apiServers.push(inst.server);
      console.log(`MUSIC API STARTED on ${host}:${port}`);
    } catch (error) {
      console.error(`MUSIC API 启动失败 (${host}:${port}):`, error);
      // 全部网卡双栈监听失败时回退纯 IPv4
      if (host === '::') {
        try {
          const fallback = await server.serveNcmApi({ port, host: '0.0.0.0' });
          if (fallback?.server) apiServers.push(fallback.server);
          console.log(`MUSIC API fallback on 0.0.0.0:${port}`);
        } catch (e2) {
          console.error(`MUSIC API IPv4 回退也失败:`, e2);
        }
      }
    }
  }
}

function stopAllApiServers(): Promise<void> {
  const servers = apiServers;
  apiServers = [];
  return new Promise((resolve) => {
    if (!servers.length) return resolve();
    let pending = servers.length;
    for (const s of servers) {
      try {
        s.close(() => {
          if (--pending === 0) resolve();
        });
      } catch {
        if (--pending === 0) resolve();
      }
    }
  });
}

/** 当前 API 服务信息（设置页展示用） */
async function getMusicApiInfo(): Promise<{
  lanApiEnabled: boolean;
  port: number;
  lanAddresses: string[];
  adapters: { name: string; address: string; family: 'IPv4' | 'IPv6' }[];
  selectedAdapters: string[];
}> {
  const settings = store.get('set') as any;
  const port = settings?.musicApiPort || 30488;
  const adapters = listAdapters();
  const selected = getSelectedAdapters();
  const lanAddresses =
    isLanApiEnabled() && selected.length
      ? [...selected]
      : adapters.map((a) => `http://${a.address}:${port}`);
  return {
    lanApiEnabled: isLanApiEnabled(),
    port,
    lanAddresses,
    adapters,
    selectedAdapters: selected
  };
}

ipcMain.handle('music-api:get-info', async () => getMusicApiInfo());

ipcMain.handle('music-api:set-lan', async (_event, payload: { enabled: boolean; adapters?: string[] }) => {
  const settings = store.get('set') as any;
  const adapters = Array.isArray(payload?.adapters)
    ? payload.adapters.filter((a) => typeof a === 'string' && a)
    : getSelectedAdapters();
  store.set('set', { ...settings, lanApiEnabled: !!payload?.enabled, lanApiAdapters: adapters });

  // 动态重启: 关闭现有服务并按新地址重新监听（端口不变）
  await stopAllApiServers();
  await startMusicApi();

  return getMusicApiInfo();
});

export { startMusicApi };
