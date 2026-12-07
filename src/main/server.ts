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

/**
 * 单地址启动并等待 listen 结果。
 * serveNcmApi 的 promise 只覆盖服务构建阶段；app.listen 的端口冲突是
 * 异步 'error' 事件，不会让 promise reject——必须显式监听，否则会变成
 * 未处理事件（进程崩溃）且永远拿不到失败原因。
 */
function serveOnce(
  host: string,
  port: number
): Promise<{ server?: import('http').Server; error?: string }> {
  const server = require('netease-cloud-music-api-alger/server');
  return server
    .serveNcmApi({ port, host })
    .then((inst: any) => {
      const srv = inst?.server;
      if (!srv) return { error: '服务实例创建失败' };
      return new Promise<{ server?: import('http').Server; error?: string }>((resolve) => {
        let settled = false;
        const finish = (r: { server?: import('http').Server; error?: string }) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(r);
        };
        // 持久 error 处理：resolve 之后也拦住，防止未处理事件把进程带走
        srv.on('error', (e: NodeJS.ErrnoException) => {
          console.error(`MUSIC API server error (${host}:${port}):`, e.code || e.message);
          finish({ error: e.code || e.message });
        });
        const timer = setTimeout(() => finish({ server: srv }), 3000);
        srv.once('listening', () => finish({ server: srv }));
      });
    })
    .catch((e: Error) => ({ error: e.message || '服务启动失败' }));
}

async function startMusicApi(): Promise<string | null> {
  console.log('MUSIC API STARTING...');

  const settings = store.get('set') as any;
  let port = settings?.musicApiPort || 30488;
  const maxRetries = 10;

  // 刚 stop 的端口可能尚未释放（TIME_WAIT / close 回调延迟），原地等待最多 ~3 秒，
  // 避免不必要的端口漂移；仍占用才递增换端口
  for (let i = 0; i < 10; i++) {
    if (await checkPortAvailable(port)) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  // 如果端口仍不可用，尝试下一个端口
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
  let lastError: string | null = null;
  let startedCount = 0;

  for (const host of hosts) {
    const res = await serveOnce(host, port);
    if (res.server) {
      apiServers.push(res.server);
      startedCount++;
      console.log(`MUSIC API STARTED on ${host}:${port}`);
      continue;
    }
    lastError = res.error || '未知错误';
    console.error(`MUSIC API 启动失败 (${host}:${port}):`, res.error);
    // 全部网卡双栈监听失败时回退纯 IPv4
    if (host === '::') {
      const fb = await serveOnce('0.0.0.0', port);
      if (fb.server) {
        apiServers.push(fb.server);
        startedCount++;
        console.log(`MUSIC API fallback on 0.0.0.0:${port}`);
      } else {
        lastError = fb.error || lastError;
        console.error(`MUSIC API IPv4 回退也失败:`, fb.error);
      }
    }
  }
  // 关键：只要有一个监听成功就算成功（如 '::' 失败但 0.0.0.0 回退成功），
  // 否则会出现「API 实际已在运行，界面却提示切换失败」的假报错
  return startedCount > 0 ? null : lastError;
}

function stopAllApiServers(): Promise<void> {
  const servers = apiServers;
  apiServers = [];
  return new Promise((resolve) => {
    if (!servers.length) return resolve();
    let pending = servers.length;
    const done = () => {
      if (--pending === 0) resolve();
    };
    for (const s of servers) {
      try {
        // 立即断开存量连接，避免 close 回调被长连接拖住
        (s as any).closeAllConnections?.();
        s.close(done);
      } catch {
        done();
      }
    }
    // 兜底：close 回调可能因服务从未成功 listen 而不触发
    setTimeout(resolve, 2000);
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

ipcMain.handle(
  'music-api:set-lan',
  async (
    _event,
    payload: { enabled: boolean; adapters?: string[]; port?: number }
  ) => {
    try {
      const settings = store.get('set') as any;
      const adapters = Array.isArray(payload?.adapters)
        ? payload.adapters.filter((a) => typeof a === 'string' && a)
        : getSelectedAdapters();

      const update: Record<string, unknown> = {
        ...settings,
        lanApiEnabled: !!payload?.enabled,
        lanApiAdapters: adapters
      };
      // 端口设置：合法范围内才接受
      const portNum = Number(payload?.port);
      if (Number.isInteger(portNum) && portNum >= 1024 && portNum <= 65535) {
        update.musicApiPort = portNum;
      }
      store.set('set', update);

      // 动态重启: 关闭现有服务并按新配置重新监听
      await stopAllApiServers();
      const err = await startMusicApi();

      const info = await getMusicApiInfo();
      return err ? { ...info, error: err } : info;
    } catch (e) {
      console.error('music-api:set-lan 处理失败:', e);
      const info = await getMusicApiInfo().catch(() => ({
        lanApiEnabled: false,
        port: 30488,
        lanAddresses: [],
        adapters: [],
        selectedAdapters: []
      }));
      return { ...info, error: (e as Error)?.message || '切换失败' };
    }
  }
);

export { startMusicApi };
