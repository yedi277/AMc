<template>
  <div class="remote-page h-full w-full bg-white dark:bg-black transition-colors duration-500 flex flex-col">
    <n-scrollbar class="flex-1">
      <!-- ========== 未连接：填写地址 / 扫描 ========== -->
      <div v-if="!connected" class="page-padding-x py-5 space-y-6">
        <!-- 手动输入地址（主要入口） -->
        <section class="space-y-2">
          <h2 class="text-sm font-medium text-neutral-800 dark:text-neutral-200">
            {{ t('remote.manualTitle') }}
          </h2>
          <div class="flex items-center gap-2">
            <input
              v-model="addressInput"
              class="flex-1 h-11 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 text-sm text-neutral-900 dark:text-white placeholder:text-neutral-400 outline-none focus:ring-2 focus:ring-primary/40"
              type="text"
              inputmode="url"
              autocapitalize="off"
              autocomplete="off"
              spellcheck="false"
              :placeholder="t('remote.manualPlaceholder')"
              @keyup.enter="connectTo(addressInput)"
            />
            <button
              class="h-11 px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50 shrink-0"
              :disabled="connecting || !addressInput.trim()"
              @click="connectTo(addressInput)"
            >
              {{ connecting ? t('remote.connecting') : t('remote.connect') }}
            </button>
          </div>
          <p class="text-[11px] leading-5 text-neutral-400">
            {{ t('remote.manualHint') }}
          </p>
        </section>

        <!-- 局域网扫描 -->
        <section class="space-y-2">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              {{ t('remote.scanTitle') }}
            </h2>
            <button
              class="text-xs px-3 py-1.5 rounded-full bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 disabled:opacity-50"
              :disabled="scanning"
              @click="startScan"
            >
              {{ scanning ? `${scanDone}/${scanTotal}` : t('remote.scanAction') }}
            </button>
          </div>

          <div
            v-if="scanning"
            class="h-1 w-full rounded-full bg-neutral-100 dark:bg-neutral-900 overflow-hidden"
          >
            <div class="h-full bg-primary transition-all" :style="{ width: `${scanPercent}%` }"></div>
          </div>

          <div v-if="foundDevices.length" class="space-y-2">
            <button
              v-for="device in foundDevices"
              :key="device.host"
              class="w-full flex items-center gap-3 p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 text-left active:scale-[0.99] transition-transform"
              @click="connectTo(`${device.host}:${device.port}`)"
            >
              <i class="ri-computer-line text-lg text-primary shrink-0"></i>
              <div class="flex-1 min-w-0">
                <p class="text-sm truncate text-neutral-900 dark:text-white">{{ device.name }}</p>
                <p class="text-[11px] text-neutral-400">{{ device.host }}:{{ device.port }}</p>
              </div>
              <i class="ri-arrow-right-s-line text-neutral-400"></i>
            </button>
          </div>
          <p v-else-if="hasScanned && !scanning" class="text-xs text-neutral-400 leading-5">
            {{ t('remote.scanEmpty') }}
          </p>
        </section>

        <!-- 最近连接 -->
        <section v-if="history.length" class="space-y-2">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              {{ t('remote.recentTitle') }}
            </h2>
            <button class="text-xs text-neutral-400" @click="clearHistory">
              {{ t('remote.recentClear') }}
            </button>
          </div>
          <div class="space-y-1.5">
            <div
              v-for="item in history"
              :key="`${item.host}:${item.port}`"
              class="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-900"
            >
              <button class="flex-1 min-w-0 text-left" @click="connectTo(`${item.host}:${item.port}`)">
                <p class="text-sm truncate text-neutral-900 dark:text-white">{{ item.name }}</p>
                <p class="text-[11px] text-neutral-400">{{ item.host }}:{{ item.port }}</p>
              </button>
              <button
                class="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400 hover:text-red-500"
                @click="removeHistory(item)"
              >
                <i class="ri-close-line"></i>
              </button>
            </div>
          </div>
        </section>

        <p v-if="errorMessage" class="text-xs text-red-500 leading-5">{{ errorMessage }}</p>
      </div>

      <!-- ========== 已连接：遥控面板 ========== -->
      <div v-else class="page-padding-x pt-4 pb-10">
        <!-- 连接状态 -->
        <div class="flex items-center justify-between mb-4">
          <span class="flex items-center gap-1.5 text-[11px] text-emerald-500 min-w-0">
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
            <span class="truncate">{{ t('remote.connected') }} · {{ deviceName }}</span>
          </span>
          <button class="shrink-0 ml-3 text-[11px] text-neutral-400" @click="disconnect">
            {{ t('remote.disconnect') }}
          </button>
        </div>

        <!-- 封面 -->
        <div class="flex justify-center">
          <div
            class="w-52 h-52 rounded-3xl overflow-hidden bg-neutral-100 dark:bg-neutral-900 ring-1 ring-black/5 dark:ring-white/10 flex items-center justify-center shadow-lg"
          >
            <img
              v-if="state.song?.picUrl"
              :src="state.song.picUrl"
              class="w-full h-full object-cover"
              @error="coverError = true"
            />
            <i v-else class="ri-music-2-line text-5xl text-neutral-300 dark:text-neutral-700"></i>
          </div>
        </div>

        <!-- 歌名 / 歌手 -->
        <div class="mt-5 text-center px-2">
          <p class="text-base font-semibold truncate text-neutral-900 dark:text-white">
            {{ state.song?.name || t('remote.nothingPlaying') }}
          </p>
          <p class="mt-1 text-xs truncate text-neutral-500 dark:text-neutral-400">
            {{ state.song?.artist || '—' }}
          </p>
        </div>

        <!-- 进度 -->
        <div class="mt-5">
          <input
            v-model.number="displayTime"
            class="remote-range w-full"
            type="range"
            min="0"
            :max="Math.max(duration, 1)"
            step="0.5"
            :disabled="!state.song"
            @input="onSeekInput"
            @change="commitSeek"
          />
          <div class="flex items-center justify-between text-[11px] text-neutral-400 mt-1">
            <span>{{ formatTime(displayTime) }}</span>
            <span>{{ formatTime(duration) }}</span>
          </div>
        </div>

        <!-- 主控制 -->
        <div class="flex items-center justify-center gap-8 mt-3">
          <button
            class="w-12 h-12 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 active:bg-neutral-100 dark:active:bg-neutral-800"
            :disabled="!state.song"
            @click="command('prev')"
          >
            <i class="ri-skip-back-fill text-2xl"></i>
          </button>
          <button
            class="w-16 h-16 rounded-full flex items-center justify-center bg-primary text-white shadow-lg shadow-primary/25 active:scale-95 transition-transform"
            :disabled="!state.song"
            @click="command('togglePlay')"
          >
            <i :class="state.isPlaying ? 'ri-pause-fill' : 'ri-play-fill'" class="text-3xl"></i>
          </button>
          <button
            class="w-12 h-12 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-200 active:bg-neutral-100 dark:active:bg-neutral-800"
            :disabled="!state.song"
            @click="command('next')"
          >
            <i class="ri-skip-forward-fill text-2xl"></i>
          </button>
        </div>

        <!-- 音量 -->
        <div class="mt-6 flex items-center gap-3">
          <button
            class="w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-neutral-500 dark:text-neutral-400"
            @click="command('toggleMute')"
          >
            <i :class="state.isMuted ? 'ri-volume-mute-line' : 'ri-volume-up-line'" class="text-lg"></i>
          </button>
          <input
            v-model.number="volumePercent"
            class="remote-range flex-1"
            type="range"
            min="0"
            max="100"
            step="1"
            @input="onVolumeInput"
            @change="commitVolume"
          />
          <span class="w-9 text-right text-[11px] text-neutral-400">{{ volumePercent }}%</span>
        </div>

        <!-- 收藏 / 播放列表 -->
        <div class="mt-5 flex items-center justify-between">
          <button
            class="flex items-center gap-1.5 px-3 h-9 rounded-full bg-neutral-100 dark:bg-neutral-900 text-xs"
            :class="state.isFavorite ? 'text-red-500' : 'text-neutral-500 dark:text-neutral-400'"
            :disabled="!state.song"
            @click="command('toggleFavorite')"
          >
            <i :class="state.isFavorite ? 'ri-heart-fill' : 'ri-heart-line'"></i>
            {{ state.isFavorite ? t('remote.favorited') : t('remote.favorite') }}
          </button>
          <button
            class="flex items-center gap-1.5 px-3 h-9 rounded-full bg-neutral-100 dark:bg-neutral-900 text-xs text-neutral-600 dark:text-neutral-300"
            @click="showQueue = true"
          >
            <i class="ri-play-list-line"></i>
            {{ t('remote.queue', { n: state.queue?.length || 0 }) }}
          </button>
        </div>

        <!-- 当前电脑 -->
        <div class="mt-6 text-center text-[11px] text-neutral-400 truncate">
          {{ currentHost }}:{{ currentPort }}
        </div>
      </div>
    </n-scrollbar>

    <!-- 队列抽屉 -->
    <transition name="remote-fade">
      <div
        v-if="showQueue && connected"
        class="fixed inset-0 z-50 bg-black/40"
        @click.self="showQueue = false"
      >
        <div
          class="absolute left-0 right-0 bottom-0 max-h-[70vh] bg-white dark:bg-neutral-900 rounded-t-2xl flex flex-col overflow-hidden"
        >
          <div class="flex items-center justify-between px-4 py-3 border-b border-neutral-100 dark:border-neutral-800">
            <span class="text-sm font-medium text-neutral-800 dark:text-neutral-200">
              {{ t('remote.queueTitle') }}
            </span>
            <button class="w-8 h-8 rounded-full flex items-center justify-center text-neutral-400" @click="showQueue = false">
              <i class="ri-close-line"></i>
            </button>
          </div>
          <div class="flex-1 overflow-y-auto py-2">
            <button
              v-for="(song, index) in state.queue"
              :key="`${song.id}-${index}`"
              class="w-full flex items-center gap-3 px-4 py-2.5 text-left"
              :class="index === state.queueIndex ? 'bg-primary/10' : ''"
              @click="playIndex(index)"
            >
              <span
                class="w-5 shrink-0 text-center text-[11px]"
                :class="index === state.queueIndex ? 'text-primary font-semibold' : 'text-neutral-400'"
              >
                <i v-if="index === state.queueIndex" class="ri-volume-up-line"></i>
                <template v-else>{{ index + 1 }}</template>
              </span>
              <div class="flex-1 min-w-0">
                <p
                  class="text-sm truncate"
                  :class="index === state.queueIndex ? 'text-primary' : 'text-neutral-900 dark:text-white'"
                >
                  {{ song.name }}
                </p>
                <p class="text-[11px] truncate text-neutral-400">{{ song.artist }}</p>
              </div>
            </button>
            <p v-if="!state.queue?.length" class="py-10 text-center text-xs text-neutral-400">
              {{ t('remote.queueEmpty') }}
            </p>
          </div>
        </div>
      </div>
    </transition>
  </div>
</template>

<script lang="ts" setup>
import { NScrollbar } from 'naive-ui';
import { computed, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
defineOptions({
  name: 'RemoteControl'
});

const { t } = useI18n();

const DEFAULT_PORT = 31888;
const HISTORY_KEY = 'amp_remote_devices';
const POLL_INTERVAL = 1000;

interface RemoteSong {
  id?: number | string;
  name?: string;
  picUrl?: string;
  artist?: string;
  album?: string;
  duration?: number;
}

interface RemotePlaybackState {
  song: RemoteSong | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  isFavorite: boolean;
  queue: RemoteSong[];
  queueIndex: number;
  playMode: number;
}

interface RemoteDevice {
  host: string;
  port: number;
  name: string;
}

const emptyState = (): RemotePlaybackState => ({
  song: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: 1,
  isMuted: false,
  isFavorite: false,
  queue: [],
  queueIndex: -1,
  playMode: 0
});

// ==================== 连接状态 ====================
const addressInput = ref('');
const connecting = ref(false);
const connected = ref(false);
const currentHost = ref('');
const currentPort = ref(DEFAULT_PORT);
const deviceName = ref('');
const errorMessage = ref('');
const state = ref<RemotePlaybackState>(emptyState());
const coverError = ref(false);

// 显示用状态（拖动时不被轮询覆盖）
const displayTime = ref(0);
const duration = computed(() => Number(state.value.duration) || 0);
const draggingSeek = ref(false);
const volumePercent = ref(100);
const draggingVolume = ref(false);

const showQueue = ref(false);

let pollTimer: ReturnType<typeof setTimeout> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let pollFailures = 0;

// ==================== 地址解析 ====================
const parseAddress = (raw: string): { host: string; port: number } | null => {
  let text = (raw || '').trim();
  if (!text) return null;
  text = text.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  const [hostPart, portPart] = text.split(':');
  if (!hostPart) return null;
  // 允许输入主机名（如 my-pc.local）；IP 与主机名都按原样使用
  const port = portPart ? Number(portPart) : DEFAULT_PORT;
  if (!Number.isFinite(port) || port <= 0 || port > 65535) return null;
  return { host: hostPart, port };
};

const baseUrl = (host: string, port: number): string => `http://${host}:${port}`;

/** 带超时的 fetch：扫描时大量并发，必须能快速放弃 */
const fetchWithTimeout = async (
  url: string,
  options: RequestInit = {},
  timeout = 8000
): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

// ==================== 连接 ====================
const connectTo = async (raw: string) => {
  const parsed = parseAddress(raw);
  if (!parsed) {
    errorMessage.value = t('remote.invalidAddress');
    return;
  }

  connecting.value = true;
  errorMessage.value = '';

  try {
    const response = await fetchWithTimeout(`${baseUrl(parsed.host, parsed.port)}/api/info`, {}, 6000);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const info = await response.json();
    if (info?.app !== 'AlgerMusicPlayer') throw new Error('not-target');

    currentHost.value = parsed.host;
    currentPort.value = parsed.port;
    deviceName.value = info.name || parsed.host;
    addressInput.value = `${parsed.host}:${parsed.port}`;
    connected.value = true;
    pollFailures = 0;

    saveHistory({ host: parsed.host, port: parsed.port, name: deviceName.value });

    if (info.state) {
      applyState(info.state);
    }
    startPolling();
  } catch (error: any) {
    const reason = error?.name === 'AbortError' ? t('remote.timeout') : t('remote.connectFailed');
    errorMessage.value = `${reason}（${parsed.host}:${parsed.port}）`;
    connected.value = false;
  } finally {
    connecting.value = false;
  }
};

const disconnect = () => {
  connected.value = false;
  state.value = emptyState();
  deviceName.value = '';
  currentHost.value = '';
  errorMessage.value = '';
  displayTime.value = 0;
  volumePercent.value = 100;
  showQueue.value = false;
  stopPolling();
};

// ==================== 状态同步 ====================
const applyState = (incoming: any) => {
  if (!incoming || typeof incoming !== 'object') return;

  if (state.value.song?.id !== incoming.song?.id) {
    coverError.value = false;
  }

  state.value = {
    ...emptyState(),
    ...incoming,
    queue: Array.isArray(incoming.queue) ? incoming.queue : state.value.queue || []
  };

  if (!draggingSeek.value) {
    displayTime.value = Number(incoming.currentTime) || 0;
  }
  if (!draggingVolume.value) {
    volumePercent.value = Math.round((Number(incoming.volume) || 0) * 100);
  }
};

const pollStatus = async () => {
  if (!connected.value) return;
  try {
    const response = await fetchWithTimeout(
      `${baseUrl(currentHost.value, currentPort.value)}/api/status`,
      {},
      4000
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    pollFailures = 0;
    applyState(data);
  } catch {
    pollFailures += 1;
    if (pollFailures >= 3) {
      errorMessage.value = t('remote.lostConnection');
      disconnect();
      return;
    }
  }
  schedulePoll();
};

const schedulePoll = () => {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = setTimeout(pollStatus, POLL_INTERVAL);
};

const startPolling = () => {
  stopPolling();
  pollFailures = 0;
  void pollStatus();

  // 本地插值：轮询间隔里让进度条平滑走，别一秒一跳
  tickTimer = setInterval(() => {
    if (!state.value.isPlaying || draggingSeek.value) return;
    const next = displayTime.value + 1;
    displayTime.value = duration.value > 0 ? Math.min(next, duration.value) : next;
  }, 1000);
};

const stopPolling = () => {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
};

/** 下发遥控指令 */
const command = async (action: string, payload?: any) => {
  if (!connected.value) return;
  try {
    await fetchWithTimeout(
      `${baseUrl(currentHost.value, currentPort.value)}/api/command`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, payload })
      },
      5000
    );
    // 立刻拉一次状态，反馈更快
    void pollStatus();
  } catch {
    errorMessage.value = t('remote.commandFailed');
  }
};

const onSeekInput = () => {
  draggingSeek.value = true;
};

const commitSeek = () => {
  draggingSeek.value = false;
  const position = Number(displayTime.value) || 0;
  void command('seek', { position });
};

let volumeTimer: ReturnType<typeof setTimeout> | null = null;

const onVolumeInput = () => {
  draggingVolume.value = true;
  if (volumeTimer) clearTimeout(volumeTimer);
  volumeTimer = setTimeout(() => {
    void command('setVolume', { volume: volumePercent.value / 100 });
    draggingVolume.value = false;
  }, 180);
};

const commitVolume = () => {
  if (volumeTimer) clearTimeout(volumeTimer);
  draggingVolume.value = false;
  void command('setVolume', { volume: volumePercent.value / 100 });
};

const playIndex = (index: number) => {
  void command('playIndex', { index });
  showQueue.value = false;
};

const formatTime = (seconds: number): string => {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
};

// ==================== 最近连接 ====================
const history = ref<RemoteDevice[]>([]);

const loadHistory = () => {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      history.value = parsed
        .filter((item) => item && item.host)
        .slice(0, 8)
        .map((item) => ({
          host: String(item.host),
          port: Number(item.port) || DEFAULT_PORT,
          name: String(item.name || item.host)
        }));
    }
  } catch {
    history.value = [];
  }
};

const persistHistory = () => {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.value));
  } catch {
    /* 存储满时忽略，不影响遥控 */
  }
};

const saveHistory = (device: RemoteDevice) => {
  history.value = [
    device,
    ...history.value.filter((item) => !(item.host === device.host && item.port === device.port))
  ].slice(0, 8);
  persistHistory();
};

const removeHistory = (device: RemoteDevice) => {
  history.value = history.value.filter(
    (item) => !(item.host === device.host && item.port === device.port)
  );
  persistHistory();
};

const clearHistory = () => {
  history.value = [];
  persistHistory();
};

// ==================== 局域网扫描 ====================
const scanning = ref(false);
const hasScanned = ref(false);
const scanDone = ref(0);
const scanTotal = ref(0);
const foundDevices = ref<RemoteDevice[]>([]);

/** 由 /24 前缀生成候选 IP */
const buildCandidates = (subnets: string[]): string[] => {
  const list: string[] = [];
  subnets.forEach((subnet) => {
    for (let i = 1; i <= 254; i += 1) list.push(`${subnet}.${i}`);
  });
  return list;
};

/** 尽力拿到手机当前内网 IP（部分 WebView 可用；失败则退回常见网段） */
const detectLocalIp = async (): Promise<string | null> => {
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (value: string | null) => {
      if (resolved) return;
      resolved = true;
      resolve(value);
    };
    try {
      const PeerConnection =
        (window as any).RTCPeerConnection ||
        (window as any).webkitRTCPeerConnection ||
        (window as any).mozRTCPeerConnection;
      if (!PeerConnection) return finish(null);

      const pc = new PeerConnection({ iceServers: [] });
      pc.createDataChannel('probe');
      pc.onicecandidate = (event: any) => {
        const candidate: string = event?.candidate?.candidate || '';
        const match = candidate.match(/(\d{1,3}(?:\.\d{1,3}){3})/);
        if (match) {
          try {
            pc.close();
          } catch {
            /* ignore */
          }
          finish(match[1]);
        }
      };
      pc.createOffer().then((offer: any) => pc.setLocalDescription(offer));
      setTimeout(() => {
        try {
          pc.close();
        } catch {
          /* ignore */
        }
        finish(null);
      }, 1500);
    } catch {
      finish(null);
    }
  });
};

const probeDevice = async (host: string, port: number): Promise<RemoteDevice | null> => {
  try {
    const response = await fetchWithTimeout(`${baseUrl(host, port)}/api/info`, {}, 500);
    if (!response.ok) return null;
    const info = await response.json();
    if (info?.app !== 'AlgerMusicPlayer') return null;
    return { host, port, name: info.name || host };
  } catch {
    return null;
  }
};

const startScan = async () => {
  if (scanning.value) return;
  scanning.value = true;
  hasScanned.value = false;
  errorMessage.value = '';
  foundDevices.value = [];
  scanDone.value = 0;

  const subnets = new Set<string>();
  // Web 打开时页面源就是电脑地址，直接取其网段
  const pageHost = window.location.hostname;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(pageHost)) {
    subnets.add(pageHost.split('.').slice(0, 3).join('.'));
  }
  const localIp = await detectLocalIp();
  if (localIp) {
    subnets.add(localIp.split('.').slice(0, 3).join('.'));
  }
  // 常见家用网段兜底（去重后最多扫 3 段，控制耗时）
  ['192.168.1', '192.168.0', '192.168.2', '10.0.0'].forEach((item) => subnets.add(item));

  const candidateSubnets = [...subnets].slice(0, 3);
  const candidates = buildCandidates(candidateSubnets);
  scanTotal.value = candidates.length;

  const CONCURRENCY = 48;
  let cursor = 0;

  const worker = async () => {
    while (cursor < candidates.length) {
      const index = cursor;
      cursor += 1;
      const host = candidates[index];
      const found = await probeDevice(host, DEFAULT_PORT);
      scanDone.value += 1;
      if (found) {
        if (!foundDevices.value.some((item) => item.host === found.host)) {
          foundDevices.value = [...foundDevices.value, found];
        }
        // 扫到即用：多数人只有一台电脑，省去再点一次
        if (foundDevices.value.length === 1 && !connected.value) {
          scanDone.value = scanTotal.value;
          cursor = candidates.length;
          void connectTo(`${found.host}:${found.port}`);
        }
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  scanning.value = false;
  hasScanned.value = true;
};

const scanPercent = computed(() => {
  if (!scanTotal.value) return 0;
  return Math.min(100, Math.round((scanDone.value / scanTotal.value) * 100));
});

// ==================== 生命周期 ====================
loadHistory();
onBeforeUnmount(() => {
  stopPolling();
  if (volumeTimer) clearTimeout(volumeTimer);
});
</script>

<style scoped>
/* 原生 range：墨水屏上比组件库滑块更省资源、拖动手感更直接 */
.remote-range {
  -webkit-appearance: none;
  appearance: none;
  height: 6px;
  border-radius: 999px;
  background: rgba(120, 120, 128, 0.2);
  outline: none;
}

.remote-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--primary-color, #22c55e);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
}

.remote-range:disabled {
  opacity: 0.4;
}

.remote-fade-enter-active,
.remote-fade-leave-active {
  transition: opacity 0.2s ease;
}

.remote-fade-enter-from,
.remote-fade-leave-to {
  opacity: 0;
}
</style>
