<template>
  <div
    class="remote-page h-full w-full bg-white dark:bg-black transition-colors duration-500 flex flex-col"
  >
    <!-- ========== 已连接：直接内嵌电脑端遥控网页 ========== -->
    <template v-if="connected">
      <div
        class="flex items-center justify-between gap-2 px-3 py-1.5 shrink-0 border-b border-black/5 dark:border-white/10"
      >
        <span class="flex items-center gap-1.5 text-[11px] text-neutral-400 min-w-0">
          <span
            class="w-1.5 h-1.5 rounded-full shrink-0"
            :class="alive ? 'bg-emerald-500' : 'bg-amber-500'"
          ></span>
          <span class="truncate">{{ deviceName }} · {{ currentHost }}:{{ currentPort }}</span>
        </span>
        <div class="flex items-center gap-3 shrink-0">
          <button class="text-[11px] text-neutral-500 dark:text-neutral-400" @click="reloadWeb">
            {{ t('remote.reload') }}
          </button>
          <button class="text-[11px] text-red-500" @click="disconnect">
            {{ t('remote.disconnect') }}
          </button>
        </div>
      </div>
      <iframe
        :key="webKey"
        :src="webUrl"
        class="flex-1 w-full border-0 bg-white dark:bg-black"
      ></iframe>
    </template>

    <!-- ========== 未连接：填写地址 / 扫描 / 最近连接 ========== -->
    <n-scrollbar v-else class="flex-1">
      <div class="page-padding-x py-5 space-y-6">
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
              <button
                class="flex-1 min-w-0 text-left"
                @click="connectTo(`${item.host}:${item.port}`)"
              >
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
    </n-scrollbar>
  </div>
</template>

<script lang="ts" setup>
import { NScrollbar } from 'naive-ui';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';

defineOptions({
  name: 'RemoteControl'
});

const { t } = useI18n();

const DEFAULT_PORT = 31888;
const HISTORY_KEY = 'amp_remote_devices';
/** 心跳间隔：只用来发现电脑端掉线，网页自身每 1s 刷新状态 */
const HEARTBEAT_INTERVAL = 5000;

interface RemoteDevice {
  host: string;
  port: number;
  name: string;
}

// ==================== 连接状态 ====================
const addressInput = ref('');
const connecting = ref(false);
const connected = ref(false);
const currentHost = ref('');
const currentPort = ref(DEFAULT_PORT);
const deviceName = ref('');
const errorMessage = ref('');
const alive = ref(true);

// ==================== 内嵌网页 ====================
const webKey = ref(0);
const webUrl = computed(() =>
  connected.value ? `${baseUrl(currentHost.value, currentPort.value)}/` : ''
);
const reloadWeb = () => {
  webKey.value += 1;
};

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let heartbeatFailures = 0;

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

// ==================== 心跳 ====================
const startHeartbeat = () => {
  stopHeartbeat();
  heartbeatFailures = 0;
  alive.value = true;
  heartbeatTimer = setInterval(async () => {
    if (!connected.value || document.hidden) return;
    try {
      const response = await fetchWithTimeout(
        `${baseUrl(currentHost.value, currentPort.value)}/api/info`,
        {},
        4000
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      heartbeatFailures = 0;
      alive.value = true;
    } catch {
      heartbeatFailures += 1;
      // 连续 3 次（约 15s）无响应才判定掉线，避免手机切后台误判
      if (heartbeatFailures >= 3) {
        alive.value = false;
        errorMessage.value = t('remote.lostConnection');
        disconnect();
      }
    }
  }, HEARTBEAT_INTERVAL);
};

const stopHeartbeat = () => {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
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
    const response = await fetchWithTimeout(
      `${baseUrl(parsed.host, parsed.port)}/api/info`,
      {},
      6000
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const info = await response.json();
    if (info?.app !== 'AlgerMusicPlayer') throw new Error('not-target');

    currentHost.value = parsed.host;
    currentPort.value = parsed.port;
    deviceName.value = info.name || parsed.host;
    addressInput.value = `${parsed.host}:${parsed.port}`;
    connected.value = true;
    webKey.value += 1;

    saveHistory({ host: parsed.host, port: parsed.port, name: deviceName.value });
    startHeartbeat();
  } catch (error: any) {
    const reason = error?.name === 'AbortError' ? t('remote.timeout') : t('remote.connectFailed');
    errorMessage.value = `${reason}（${parsed.host}:${parsed.port}）`;
    connected.value = false;
  } finally {
    connecting.value = false;
  }
};

const disconnect = () => {
  stopHeartbeat();
  connected.value = false;
  deviceName.value = '';
  currentHost.value = '';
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
onMounted(() => {
  if (connected.value) startHeartbeat();
});
onBeforeUnmount(() => {
  stopHeartbeat();
});
</script>
