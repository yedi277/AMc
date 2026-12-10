/**
 * WebDAV 客户端（渲染层，跨端统一出口）
 *
 * - Electron：配置与请求都交给主进程（密码走 safeStorage 加密、node-fetch 天然绕过 CORS）
 * - Android（Capacitor）：配置存 localStorage，请求走 CapacitorHttp 原生网络栈，不受 WebView 的 CORS 限制
 * - 浏览器：配置存 localStorage，请求走 fetch（需要 WebDAV 服务端允许跨域）
 *
 * 远端结构与主进程一致：<用户目录>/AlgerMusicPlayer/backup.json
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';

import { createDefaultWebdavConfig, type WebdavConfig, type WebdavErrorKind, type WebdavResult } from '../../shared/webdav';
import { isElectron } from '@/utils';

const LOCAL_KEY = 'amp_webdav_config';
const BACKUP_DIR = 'AlgerMusicPlayer';
const BACKUP_FILE = 'backup.json';
const TIMEOUT_MS = 30000;

/** 原生网络栈是否可用（安卓 App） */
const isNativeHttp = (): boolean => {
  if (isElectron) return false;
  try {
    return Boolean(Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
};

// ==================== 配置读写 ====================

type StoredConfig = {
  url: string;
  username: string;
  /** 仅做 base64 混淆，避免明文肉眼可见；不是加密，安全性与浏览器保存密码相当 */
  password: string;
};

const encodePassword = (password: string): string => {
  try {
    const bytes = new TextEncoder().encode(password);
    let binary = '';
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary);
  } catch {
    return password;
  }
};

const decodePassword = (value: string): string => {
  if (!value) return '';
  try {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return value;
  }
};

/** 读取配置：Electron 走主进程，其他端走 localStorage */
export const readWebdavConfig = async (): Promise<WebdavConfig> => {
  if (isElectron && window.api?.webdavGetConfig) {
    return window.api.webdavGetConfig();
  }

  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return createDefaultWebdavConfig();
    const parsed = JSON.parse(raw) as StoredConfig;
    return {
      url: String(parsed?.url || ''),
      username: String(parsed?.username || ''),
      password: decodePassword(String(parsed?.password || ''))
    };
  } catch {
    return createDefaultWebdavConfig();
  }
};

/** 保存配置：Electron 走主进程（safeStorage），其他端写 localStorage */
export const saveWebdavConfig = async (config: WebdavConfig): Promise<void> => {
  if (isElectron && window.api?.webdavSaveConfig) {
    await window.api.webdavSaveConfig(config);
    return;
  }

  const stored: StoredConfig = {
    url: String(config.url || '').trim(),
    username: String(config.username || '').trim(),
    password: encodePassword(String(config.password || ''))
  };
  localStorage.setItem(LOCAL_KEY, JSON.stringify(stored));
};

// ==================== 请求层 ====================

class WebdavFailure extends Error {
  constructor(
    public kind: WebdavErrorKind,
    public status?: number
  ) {
    super(status ? `WebDAV ${kind} (${status})` : `WebDAV ${kind}`);
  }
}

const getBaseUrl = (config: WebdavConfig): string => {
  let parsed: URL;
  try {
    parsed = new URL(String(config.url || '').trim());
  } catch {
    throw new WebdavFailure('invalidUrl');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new WebdavFailure('invalidUrl');
  }
  return parsed.href.replace(/\/+$/, '');
};

const toBase64 = (text: string): string => {
  try {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    return btoa(binary);
  } catch {
    return '';
  }
};

interface SimpleResponse {
  status: number;
  text: () => Promise<string>;
}

const nativeRequest = async (
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: string
): Promise<SimpleResponse> => {
  const response = await CapacitorHttp.request({
    url,
    method,
    headers,
    data: body,
    responseType: 'text',
    connectTimeout: TIMEOUT_MS,
    readTimeout: TIMEOUT_MS
  });
  const data: any = response.data;
  const text = typeof data === 'string' ? data : data == null ? '' : JSON.stringify(data);
  return { status: Number(response.status) || 0, text: async () => text };
};

const webRequest = async (
  url: string,
  method: string,
  headers: Record<string, string>,
  body?: string
): Promise<SimpleResponse> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method,
      headers,
      body,
      signal: controller.signal
    });
    return { status: response.status, text: () => response.text() };
  } catch (error) {
    console.error(`[webdav] ${method} 请求失败:`, error);
    throw new WebdavFailure('network');
  } finally {
    clearTimeout(timer);
  }
};

const request = async (
  config: WebdavConfig,
  method: string,
  url: string,
  options: { headers?: Record<string, string>; body?: string } = {}
): Promise<SimpleResponse> => {
  const headers: Record<string, string> = { ...options.headers };
  if (config.username) {
    headers.Authorization = `Basic ${toBase64(`${config.username}:${config.password}`)}`;
  }

  let response: SimpleResponse;
  try {
    response = isNativeHttp()
      ? await nativeRequest(url, method, headers, options.body)
      : await webRequest(url, method, headers, options.body);
  } catch (error) {
    if (error instanceof WebdavFailure) throw error;
    console.error(`[webdav] ${method} 请求异常:`, error);
    throw new WebdavFailure('network');
  }

  if (response.status === 401 || response.status === 403) {
    throw new WebdavFailure('auth', response.status);
  }
  return response;
};

// ==================== 对外操作 ====================

/** 测试连接：PROPFIND 根目录 */
export const testWebdavConnection = async (): Promise<WebdavResult<void>> => {
  try {
    const config = await readWebdavConfig();
    const response = await request(config, 'PROPFIND', `${getBaseUrl(config)}/`, {
      headers: { Depth: '0' }
    });
    if (response.status < 200 || response.status >= 300) {
      throw new WebdavFailure('http', response.status);
    }
    return { ok: true, data: undefined };
  } catch (error) {
    return toFailure(error);
  }
};

/** 上传备份：先 MKCOL 建目录（已存在会报错，忽略），再 PUT 文件 */
export const uploadWebdavBackup = async (content: string): Promise<WebdavResult<void>> => {
  try {
    const config = await readWebdavConfig();
    const dirUrl = `${getBaseUrl(config)}/${BACKUP_DIR}`;

    try {
      await request(config, 'MKCOL', `${dirUrl}/`);
    } catch (error) {
      // 目录已存在时各家服务端返回 405/301，或原生栈直接抛错；成败交给后面的 PUT 判定
      if (error instanceof WebdavFailure && error.kind === 'auth') throw error;
    }

    const response = await request(config, 'PUT', `${dirUrl}/${BACKUP_FILE}`, {
      // 用 octet-stream 而不是 application/json：CapacitorHttp 对 json 类型的 data
      // 会再序列化一次，字符串会被包成带转义的 JSON，备份内容就坏了
      headers: { 'Content-Type': 'application/octet-stream' },
      body: content
    });
    if (response.status < 200 || response.status >= 300) {
      throw new WebdavFailure('http', response.status);
    }
    return { ok: true, data: undefined };
  } catch (error) {
    return toFailure(error);
  }
};

/** 下载备份：远端还没有文件时返回 null */
export const downloadWebdavBackup = async (): Promise<WebdavResult<string | null>> => {
  try {
    const config = await readWebdavConfig();
    const response = await request(
      config,
      'GET',
      `${getBaseUrl(config)}/${BACKUP_DIR}/${BACKUP_FILE}`
    );
    if (response.status === 404) return { ok: true, data: null };
    if (response.status < 200 || response.status >= 300) {
      throw new WebdavFailure('http', response.status);
    }
    return { ok: true, data: await response.text() };
  } catch (error) {
    return toFailure(error);
  }
};

const toFailure = <T>(error: unknown): WebdavResult<T> => {
  if (error instanceof WebdavFailure) {
    return { ok: false, error: error.kind, status: error.status };
  }
  console.error('[webdav] 操作失败:', error);
  return { ok: false, error: 'network' };
};
