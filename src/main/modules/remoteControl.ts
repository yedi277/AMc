import cors from 'cors';
import { app as electronApp, ipcMain } from 'electron';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { getStore } from './config';

// 定义远程控制相关接口
export interface RemoteControlConfig {
  enabled: boolean;
  port: number;
  allowedIps: string[];
}

// 默认配置
export const defaultRemoteControlConfig: RemoteControlConfig = {
  enabled: false,
  port: 31888,
  allowedIps: []
};

/** 极简歌曲信息，够遥控端展示即可（完整对象体积太大没必要传） */
export interface RemoteSong {
  id?: number | string;
  name?: string;
  picUrl?: string;
  /** 歌手名，已拼接为「A / B」 */
  artist?: string;
  album?: string;
  duration?: number;
}

/** 渲染层上报给主进程的播放状态快照 */
export interface RemotePlaybackState {
  song: RemoteSong | null;
  isPlaying: boolean;
  /** 当前播放位置（秒） */
  currentTime: number;
  /** 总时长（秒） */
  duration: number;
  /** 0~1 */
  volume: number;
  isMuted: boolean;
  isFavorite: boolean;
  queue: RemoteSong[];
  queueIndex: number;
  /** 0 顺序 1 随机 2 单曲 */
  playMode: number;
  updatedAt?: number;
}

const emptyState: RemotePlaybackState = {
  song: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: 1,
  isMuted: false,
  isFavorite: false,
  queue: [],
  queueIndex: -1,
  playMode: 0,
  updatedAt: 0
};

let appServer: express.Application | null = null;
let server: any = null;
let mainWindowRef: Electron.BrowserWindow | null = null;
let activeConfig: RemoteControlConfig = defaultRemoteControlConfig;
let remoteState: RemotePlaybackState = { ...emptyState };

// 获取本地IP地址
function getLocalIpAddresses(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];

  for (const key in interfaces) {
    const iface = interfaces[key];
    if (iface) {
      for (const alias of iface) {
        if (alias.family === 'IPv4' && !alias.internal) {
          addresses.push(alias.address);
        }
      }
    }
  }

  return addresses;
}

/** 把渲染层发来的指令转发到渲染进程（窗口在托盘/最小化时 webContents 依然可用） */
function sendCommand(action: string, payload?: any): boolean {
  const win = mainWindowRef;
  if (!win || win.isDestroyed() || !win.webContents || win.webContents.isDestroyed()) {
    return false;
  }
  try {
    win.webContents.send('remote-control', { action, payload });
    return true;
  } catch (error) {
    console.error('[RemoteControl] 指令下发失败:', error);
    return false;
  }
}

// 初始化远程控制服务
export function initializeRemoteControl(mainWindow: Electron.BrowserWindow) {
  mainWindowRef = mainWindow;
  const store = getStore() as any;
  let config = store.get('remoteControl') as RemoteControlConfig;

  // 如果配置不存在，使用默认配置
  if (!config) {
    config = defaultRemoteControlConfig;
    store.set('remoteControl', config);
  }
  activeConfig = config;

  // 兼容旧链路：歌词/迷你播放器等处仍会单独上报歌曲与播放态
  ipcMain.on('update-current-song', (_, song: any) => {
    remoteState.song = normalizeSong(song) || remoteState.song;
    remoteState.updatedAt = Date.now();
  });

  ipcMain.on('update-play-state', (_, playing: boolean) => {
    remoteState.isPlaying = Boolean(playing);
    remoteState.updatedAt = Date.now();
  });

  // 渲染层完整状态上报（1s 一次 + 关键状态变化时立即上报）
  ipcMain.on('update-remote-state', (_, state: RemotePlaybackState) => {
    if (!state || typeof state !== 'object') return;
    remoteState = {
      ...emptyState,
      ...state,
      // 队列走独立通道，这里保留现有值，避免每秒覆盖
      queue: remoteState.queue,
      song: normalizeSong(state.song)
    };
    remoteState.updatedAt = Date.now();
  });

  // 播放队列独立上报（列表变化时才发）
  ipcMain.on('update-remote-queue', (_, queue: RemoteSong[]) => {
    if (!Array.isArray(queue)) return;
    remoteState.queue = queue;
    remoteState.updatedAt = Date.now();
  });

  // 监听远程控制配置变化
  ipcMain.on('update-remote-control-config', (_, newConfig: RemoteControlConfig) => {
    if (server) {
      stopServer();
    }

    store.set('remoteControl', newConfig);
    activeConfig = newConfig;

    if (newConfig.enabled) {
      startServer(newConfig);
    }
  });

  // 获取远程控制配置
  ipcMain.handle('get-remote-control-config', () => {
    const config = store.get('remoteControl') as RemoteControlConfig;
    return config || defaultRemoteControlConfig;
  });

  // 获取本地IP地址
  ipcMain.handle('get-local-ip-addresses', () => {
    return getLocalIpAddresses();
  });

  // 如果启用了远程控制，启动服务器
  if (config.enabled) {
    startServer(config);
  }
}

/** 把完整歌曲对象压成遥控端需要的字段 */
function normalizeSong(song: any): RemoteSong | null {
  if (!song || !song.id) return null;
  const artist =
    song.artistNames ||
    song.ar?.map((item: any) => item?.name).filter(Boolean).join(' / ') ||
    song.artists?.map((item: any) => item?.name).filter(Boolean).join(' / ') ||
    // 本地导入的歌曲没有 ar/artists 数组，歌手通常就是字符串
    (typeof song.artist === 'string' ? song.artist : '') ||
    (typeof song.singer === 'string' ? song.singer : '') ||
    (Array.isArray(song.singers)
      ? song.singers.map((item: any) => item?.name).filter(Boolean).join(' / ')
      : '') ||
    '';
  return {
    id: song.id,
    name: song.name || '',
    picUrl: song.picUrl || song.al?.picUrl || '',
    artist,
    album: song.al?.name || song.album || '',
    duration: Number(song.duration || song.dt || 0) || 0
  };
}

// 启动远程控制服务器
function startServer(config: RemoteControlConfig) {
  if (!mainWindowRef) {
    console.error('主窗口未初始化，无法启动远程控制服务');
    return;
  }

  appServer = express();

  // 跨域配置：手机 App / 浏览器从任意来源访问
  appServer.use(cors());
  appServer.use(express.json({ limit: '1mb' }));

  // IP 过滤中间件
  appServer.use((req, res, next) => {
    const clientIp = req.ip || req.socket.remoteAddress || '';
    const cleanIp = clientIp.replace(/^::ffff:/, ''); // 移除IPv6前缀
    const allowed = config.allowedIps || [];
    if (allowed.length === 0 || allowed.includes(cleanIp)) {
      next();
    } else {
      res.status(403).json({ error: '未授权的IP地址', ip: cleanIp });
    }
  });

  // 路由配置
  setupRoutes(appServer);

  // 启动服务器
  try {
    server = appServer.listen(config.port, () => {
      console.log(`远程控制服务已启动，监听端口: ${config.port}`);
      getLocalIpAddresses().forEach((ip) => {
        console.log(`  可访问地址: http://${ip}:${config.port}`);
      });
    });
    server.on('error', (error: any) => {
      console.error('远程控制服务运行异常:', error?.message || error);
    });
  } catch (error) {
    console.error('启动远程控制服务失败:', error);
  }
}

// 停止远程控制服务器
function stopServer() {
  if (server) {
    server.close();
    server = null;
    appServer = null;
    console.log('远程控制服务已停止');
  }
}

/** 支持的遥控动作 */
const SUPPORTED_ACTIONS = new Set([
  'togglePlay',
  'play',
  'pause',
  'next',
  'prev',
  'seek',
  'setVolume',
  'volumeUp',
  'volumeDown',
  'toggleMute',
  'toggleFavorite',
  'togglePlayMode',
  'playIndex'
]);

/** 本地封面目录（下载/缓存封面都落在这里） */
function getCoverDir(): string {
  try {
    return path.join(electronApp.getPath('userData'), 'AudioCovers');
  } catch {
    return '';
  }
}

/**
 * 把夹带 local:// 的封面地址改写成遥控端能直接加载的路径。
 * 渲染层上报的是 local:///C:/Users/xx/AppData/Roaming/.../AudioCovers/abc.jpg，
 * 浏览器和安卓 WebView 都打不开这种协议，统一映射到 /covers/abc.jpg（同源相对路径）。
 */
function normalizeCoverUrl(picUrl?: string): string {
  if (!picUrl) return '';
  if (picUrl.startsWith('local://')) {
    const fileName = picUrl.split('/').pop() || '';
    return fileName ? `/covers/${encodeURIComponent(fileName)}` : '';
  }
  return picUrl;
}

/** 输出给遥控端的状态副本：封面地址已改写，其余字段原样保留 */
function toWebState(state: RemotePlaybackState): RemotePlaybackState {
  if (!state || !state.song) return state;
  return { ...state, song: { ...state.song, picUrl: normalizeCoverUrl(state.song.picUrl) } };
}

// 设置路由
function setupRoutes(app: express.Application) {
  /** 封面静态目录：手机端靠它显示封面 */
  const coverDir = getCoverDir();
  if (coverDir && fs.existsSync(coverDir)) {
    app.use('/covers', express.static(coverDir, { maxAge: '7d', fallthrough: true }));
  }

  /** 设备信息：遥控端用它做扫描识别与连接确认 */
  app.get('/api/info', (_, res) => {
    res.json({
      app: 'AlgerMusicPlayer',
      name: os.hostname(),
      platform: process.platform,
      version: electronApp.getVersion?.() || '',
      port: activeConfig.port,
      ips: getLocalIpAddresses(),
      state: toWebState(remoteState)
    });
  });

  // 获取当前播放状态
  app.get('/api/status', (_, res) => {
    // currentSong / isPlaying 是旧网页遥控面板用的字段名，与完整状态一起返回
    const state = toWebState(remoteState);
    res.json({
      ...state,
      currentSong: state.song
    });
  });

  /** 通用指令入口：遥控端只需这一个端点 */
  app.post('/api/command', (req, res) => {
    const action = String(req.body?.action || '');
    const payload = req.body?.payload ?? req.body?.value ?? req.body;

    if (!SUPPORTED_ACTIONS.has(action)) {
      return res.status(400).json({ error: `不支持的动作: ${action || '(空)'}` });
    }

    const ok = sendCommand(action, payload);
    if (!ok) {
      return res.status(503).json({ error: '播放窗口未就绪' });
    }
    // 乐观更新：让遥控端立刻看到反馈，真实状态由渲染层随后覆盖
    applyOptimisticState(action, payload);
    res.json({ success: true, state: toWebState(remoteState) });
  });

  // 播放/暂停
  app.post('/api/toggle-play', (_, res) => {
    sendCommand('togglePlay');
    applyOptimisticState('togglePlay');
    res.json({ success: true, message: '已发送播放/暂停指令' });
  });

  // 上一首
  app.post('/api/prev', (_, res) => {
    sendCommand('prev');
    res.json({ success: true, message: '已发送上一首指令' });
  });

  // 下一首
  app.post('/api/next', (_, res) => {
    sendCommand('next');
    res.json({ success: true, message: '已发送下一首指令' });
  });

  // 音量加
  app.post('/api/volume-up', (_, res) => {
    sendCommand('volumeUp');
    res.json({ success: true, message: '已发送音量加指令' });
  });

  // 音量减
  app.post('/api/volume-down', (_, res) => {
    sendCommand('volumeDown');
    res.json({ success: true, message: '已发送音量减指令' });
  });

  // 收藏/取消收藏
  app.post('/api/toggle-favorite', (_, res) => {
    sendCommand('toggleFavorite');
    res.json({ success: true, message: '已发送收藏/取消收藏指令' });
  });

  // 提供远程控制界面HTML
  app.get('/', (_, res) => {
    try {
      const resourcesPath = process.resourcesPath || '';
      const isDev = process.env.NODE_ENV === 'development';
      const htmlPath = path.join(process.cwd(), 'resources', 'html', 'remote-control.html');
      const finalPath = isDev ? htmlPath : path.join(resourcesPath, 'html', 'remote-control.html');

      if (fs.existsSync(finalPath)) {
        res.sendFile(finalPath);
      } else {
        res.status(404).send('远程控制界面文件未找到');
        console.error('远程控制界面文件不存在:', finalPath);
      }
    } catch (error) {
      console.error('加载远程控制界面失败:', error);
      res.status(500).send('加载远程控制界面失败');
    }
  });
}

/** 指令下发后立即在快照上体现，避免遥控端等下一轮轮询才有反馈 */
function applyOptimisticState(action: string, payload?: any) {
  switch (action) {
    case 'togglePlay':
      remoteState.isPlaying = !remoteState.isPlaying;
      break;
    case 'play':
      remoteState.isPlaying = true;
      break;
    case 'pause':
      remoteState.isPlaying = false;
      break;
    case 'seek': {
      const position = Number(payload?.position ?? payload);
      if (Number.isFinite(position) && position >= 0) {
        remoteState.currentTime = Math.min(position, remoteState.duration || position);
      }
      break;
    }
    case 'setVolume': {
      const volume = Number(payload?.volume ?? payload);
      if (Number.isFinite(volume)) {
        remoteState.volume = Math.min(1, Math.max(0, volume));
        remoteState.isMuted = remoteState.volume === 0;
      }
      break;
    }
    case 'volumeUp':
      remoteState.volume = Math.min(1, Math.round((remoteState.volume + 0.1) * 100) / 100);
      remoteState.isMuted = false;
      break;
    case 'volumeDown':
      remoteState.volume = Math.max(0, Math.round((remoteState.volume - 0.1) * 100) / 100);
      break;
    case 'toggleMute':
      remoteState.isMuted = !remoteState.isMuted;
      break;
    case 'toggleFavorite':
      remoteState.isFavorite = !remoteState.isFavorite;
      break;
    case 'togglePlayMode':
      // 与渲染层一致：顺序(0) → 单曲(1) → 随机(2) → 顺序；心动(3) 回落顺序
      remoteState.playMode = remoteState.playMode === 3 ? 0 : (remoteState.playMode + 1) % 3;
      break;
    default:
      break;
  }
  remoteState.updatedAt = Date.now();
}
