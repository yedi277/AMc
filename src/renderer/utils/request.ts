import axios, { InternalAxiosRequestConfig } from 'axios';

import { useUserStore } from '@/store/modules/user';

import { getSetData, isElectron, isMobile } from '.';

let setData: any = null;

// 本地线路探测: 站点目录存在 api.php 时自动切换本地 PHP API, 否则走默认线路
// 线路模型(2026-12-07): 默认线路 = 网络线路(PHP API); Cloudflare 降为备用线路
const NETWORK_API_BASE = 'http://d.527733.xyz:8000/music/api.php';
const BACKUP_API_BASE = import.meta.env.VITE_API as string;
// https 页面无法请求 http 接口(浏览器混合内容拦截), 此时默认走 Cloudflare 备用
const getDefaultApiBase = (): string =>
  typeof location !== 'undefined' && location.protocol === 'https:'
    ? BACKUP_API_BASE
    : NETWORK_API_BASE;
let detectedApiBase: string | null = null;
let apiDetectPromise: Promise<string> | null = null;

// 用户自定义 API 线路: 音源设置里手动写入, 地址可读写(显示实际地址, 可编辑改写)
const CUSTOM_API_KEY = 'custom-api-base';
// 线路类型标记: backup=备用(Cloudflare) / custom=其他自定义地址
// (旧 php 标记读取时视为默认: 网络线路已成为默认线路)
const CUSTOM_KIND_KEY = 'custom-api-kind';
// 手动输入过的线路历史记录(最近优先, 最多保留 8 条), 设置页可点击选择
const CUSTOM_HISTORY_KEY = 'custom-api-history';

export type CustomApiKind = 'backup' | 'custom';
export type ApiLineKind = 'default' | CustomApiKind;

export const getCustomApiBase = (): string => {
  try {
    const v = (localStorage.getItem(CUSTOM_API_KEY) || '').trim();
    if (v && /^https?:\/\//i.test(v)) return v.replace(/\/+$/, '');
  } catch {
    // localStorage 不可用时忽略
  }
  return '';
};

/** 线路输入历史（最近优先） */
export const getCustomApiHistory = (): string[] => {
  try {
    const raw = localStorage.getItem(CUSTOM_HISTORY_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr)
      ? arr.filter((x) => typeof x === 'string' && /^https?:\/\//i.test(x))
      : [];
  } catch {
    return [];
  }
};

/** 记录一条线路输入历史（去重、最近优先、最多 8 条） */
export const addCustomApiHistory = (url: string): void => {
  const v = (url || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(v)) return;
  const list = getCustomApiHistory().filter((x) => x !== v);
  list.unshift(v);
  try {
    localStorage.setItem(CUSTOM_HISTORY_KEY, JSON.stringify(list.slice(0, 8)));
  } catch {
    // 忽略
  }
};

/** 删除一条线路输入历史 */
export const removeCustomApiHistory = (url: string): void => {
  const v = (url || '').trim().replace(/\/+$/, '');
  try {
    localStorage.setItem(
      CUSTOM_HISTORY_KEY,
      JSON.stringify(getCustomApiHistory().filter((x) => x !== v))
    );
  } catch {
    // 忽略
  }
};

export const setCustomApiBase = (url: string, kind: CustomApiKind = 'custom'): void => {
  const v = (url || '').trim();
  try {
    if (v && /^https?:\/\//i.test(v)) {
      localStorage.setItem(CUSTOM_API_KEY, v.replace(/\/+$/, ''));
      localStorage.setItem(CUSTOM_KIND_KEY, kind);
    } else {
      localStorage.removeItem(CUSTOM_API_KEY);
      localStorage.removeItem(CUSTOM_KIND_KEY);
    }
  } catch {
    // localStorage 不可用时忽略
  }
};

/** 当前线路类型（用于设置页状态显示：默认网络 / 备用(Cloudflare) / 自定义） */
export const getApiLineKind = (): ApiLineKind => {
  if (!getCustomApiBase()) return 'default';
  try {
    const k = (localStorage.getItem(CUSTOM_KIND_KEY) || '').trim();
    // 旧 php 标记迁移: 网络线路已成为默认线路, 原 PHP 地址与默认一致
    if (k === 'php') return 'default';
    if (k === 'backup' || k === 'custom') return k;
  } catch {
    // 忽略
  }
  // 无标记或旧 local 标记时按地址特征兜底判断
  const base = getCustomApiBase();
  if (/api\.php/i.test(base)) return 'default';
  return 'custom';
};

async function detectLocalApi(): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch('./api.php?action=ping', { signal: controller.signal });
    clearTimeout(timer);
    const data = await res.json();
    if (data && data.code === 200 && data.pong) return './api.php';
  } catch {
    // 探测失败 → 默认线路
  }
  return getDefaultApiBase();
}

const getApiBase = (): string => {
  if (window.electron) return `http://127.0.0.1:${setData?.musicApiPort}`;
  // 自定义线路优先: 用户手动写入的新地址, 服务器挂了也能立即切换
  const custom = getCustomApiBase();
  if (custom) return custom;
  if (detectedApiBase) return detectedApiBase;
  if (!apiDetectPromise) {
    apiDetectPromise = detectLocalApi().then((base) => {
      detectedApiBase = base;
      return base;
    });
  }
  // 探测完成前先用默认线路, 探测成功后自动切换
  return getDefaultApiBase();
};

// 模块加载即开始探测
getApiBase();

// 扩展请求配置接口
interface CustomAxiosRequestConfig extends InternalAxiosRequestConfig {
  retryCount?: number;
  noRetry?: boolean;
}

const baseURL = window.electron
  ? `http://127.0.0.1:${setData?.musicApiPort}`
  : getApiBase();

const request = axios.create({
  baseURL,
  timeout: 15000,
  withCredentials: true
});

// 最大重试次数
const MAX_RETRIES = 1;
// 重试延迟（毫秒）
const RETRY_DELAY = 500;

// 请求拦截器
request.interceptors.request.use(
  (config: CustomAxiosRequestConfig) => {
    setData = getSetData();
    config.baseURL = window.electron
      ? `http://127.0.0.1:${setData?.musicApiPort}`
      : getApiBase();
    // 只在retryCount未定义时初始化为0
    if (config.retryCount === undefined) {
      config.retryCount = 0;
    }

    // 在请求发送之前做一些处理
    // 在get请求params中添加timestamp
    config.params = {
      ...config.params,
      timestamp: Date.now(),
      device: isElectron ? 'pc' : isMobile ? 'mobile' : 'web'
    };
    const token = localStorage.getItem('token');
    if (token && config.method !== 'post') {
      config.params.cookie = config.params.cookie !== undefined ? config.params.cookie : token;
    } else if (token && config.method === 'post') {
      config.data = {
        ...config.data,
        cookie: token
      };
    }
    if (isElectron) {
      const proxyConfig = setData?.proxyConfig;
      if (proxyConfig?.enable && ['http', 'https'].includes(proxyConfig?.protocol)) {
        config.params.proxy = `${proxyConfig.protocol}://${proxyConfig.host}:${proxyConfig.port}`;
      }
      if (setData.enableRealIP && setData.realIP) {
        config.params.realIP = setData.realIP;
      }
    }

    return config;
  },
  (error) => {
    // 当请求异常时做一些处理
    return Promise.reject(error);
  }
);

const NO_RETRY_URLS = ['暂时没有'];

// 响应拦截器
request.interceptors.response.use(
  (response) => {
    return response;
  },
  async (error) => {
    console.error('error', error);
    const config = error.config as CustomAxiosRequestConfig;

    // 如果没有配置，直接返回错误
    if (!config) {
      return Promise.reject(error);
    }

    // 处理 301 状态码：登录态失效，重试同一请求无意义，清除登录信息后直接拒绝
    if (error.response?.status === 301 && config.params?.noLogin !== true) {
      // 使用 store mutation 清除用户信息
      const userStore = useUserStore();
      userStore.handleLogout();
      console.log('301 状态码：登录态已失效，已清除登录信息，不再重试');
      return Promise.reject(error);
    }

    // 默认网络线路连不上（Network Error）：自动降级到备用(Cloudflare)线路，
    // 拦截器重试时 getApiBase() 会拿到降级后的地址，本次重试即生效
    if (
      !window.electron &&
      config.baseURL &&
      config.baseURL.startsWith(NETWORK_API_BASE) &&
      /network error/i.test(String(error.message || ''))
    ) {
      if (detectedApiBase !== BACKUP_API_BASE) {
        console.warn('默认网络线路不可达，自动降级到备用(Cloudflare)线路');
        detectedApiBase = BACKUP_API_BASE;
        apiDetectPromise = null;
      }
    }

    // 检查是否还可以重试
    if (
      config.retryCount !== undefined &&
      config.retryCount < MAX_RETRIES &&
      !NO_RETRY_URLS.includes(config.url as string) &&
      !config.noRetry
    ) {
      config.retryCount++;
      console.error(`请求重试第 ${config.retryCount} 次`);

      // 延迟重试
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));

      // 重新发起请求
      return request(config);
    }

    console.error(`重试${MAX_RETRIES}次后仍然失败`);
    return Promise.reject(error);
  }
);

export default request;
