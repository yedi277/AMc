<template>
  <setting-section v-if="!isElectron" title="缓存管理">
    <setting-item title="缓存上限" description="缓存占用达到上限后将不再无限增长">
      <template #action>
        <s-select v-model="cacheLimitModel" :options="cacheLimitOptions" width="w-40 max-md:w-full" />
      </template>
    </setting-item>

    <setting-item title="自动清理" description="缓存达到上限时自动清理图片、歌曲链接与歌词缓存">
      <n-switch v-model:value="autoCleanModel">
        <template #checked>开</template>
        <template #unchecked>关</template>
      </n-switch>
    </setting-item>

    <setting-item
      title="缓存状态"
      :description="`已用 ${formatCacheBytes(usage.totalBytes)} / 上限 ${limitText}`"
    >
      <template #action>
        <div class="flex items-center gap-3 max-md:flex-wrap">
          <div class="w-40 max-md:w-32">
            <n-progress type="line" :percentage="usagePercent" />
          </div>
          <s-btn @click="refreshUsage">刷新</s-btn>
          <s-btn variant="danger" @click="handleClearNow">立即清理</s-btn>
        </div>
      </template>
    </setting-item>

    <setting-item title="占用明细" description="正式下载存放在 Download/Music，推荐缓存存放在 Download/Music/cache，下载管理见「本地音乐」页">
      <template #action>
        <div class="text-xs text-neutral-500 dark:text-neutral-400 space-y-0.5">
          <p>已下载 {{ normalCount }} 首 · {{ formatCacheBytes(normalBytes) }}</p>
          <p>推荐缓存 {{ cacheCount }} 首 · {{ formatCacheBytes(cacheBytes) }}</p>
          <p>图片 {{ usage.imageCount }} 张 · {{ formatCacheBytes(usage.imagesBytes) }}</p>
          <p>本地数据 · {{ formatCacheBytes(storageBytes) }}</p>
        </div>
      </template>
    </setting-item>

    <!-- 随机推荐缓存（仅 Capacitor App 内） -->
    <setting-item
      v-if="isCapacitorNative"
      title="随机推荐缓存"
      description="随机挑选所选风格的歌曲缓存到 Download/Music/cache，缓存歌曲在「本地音乐」页可见，可一键转为正式下载"
    >
      <template #action>
        <s-btn :disabled="cacheTask.running" @click="openRecommendModal">
          <i class="ri-shuffle-line mr-1" />随机缓存
        </s-btn>
      </template>
    </setting-item>
  </setting-section>

  <!-- 随机推荐缓存弹窗：选风格 + 数量 -->
  <n-modal
    v-model:show="recommendModalVisible"
    preset="card"
    title="随机推荐缓存"
    class="w-[22rem] max-w-[92vw]"
    :mask-closable="!cacheTask.running"
    :closable="!cacheTask.running"
  >
    <div class="space-y-4">
      <template v-if="!cacheTask.running">
        <div>
          <p class="text-sm font-medium mb-1.5">音乐风格</p>
          <s-select
            v-model="selectedStyle"
            :options="styleOptions"
            width="w-full"
            placeholder="选择风格"
          />
        </div>
        <div>
          <p class="text-sm font-medium mb-1.5">缓存数量</p>
          <s-select v-model="selectedCount" :options="countOptions" width="w-full" />
        </div>
      </template>

      <template v-else>
        <div class="space-y-2">
          <p class="text-sm">
            正在缓存 {{ cacheTask.done + 1 }} / {{ cacheTask.total }} 首
          </p>
          <p class="text-xs text-neutral-500 dark:text-neutral-400 truncate">
            {{ cacheTask.currentName }}
          </p>
          <n-progress type="line" :percentage="cachePercent" :show-indicator="false" />
          <p class="text-xs text-neutral-400">
            成功 {{ cacheTask.success }} 首<template v-if="cacheTask.failed > 0">
              · 失败 {{ cacheTask.failed }} 首</template
            >
          </p>
        </div>
      </template>

      <div class="flex justify-end gap-2">
        <s-btn
          v-if="!cacheTask.running"
          variant="danger"
          @click="recommendModalVisible = false"
        >
          取消
        </s-btn>
        <s-btn v-if="!cacheTask.running" :disabled="!selectedStyle" @click="startRecommendCache">
          开始缓存
        </s-btn>
        <s-btn v-else variant="danger" @click="cancelRecommendCache">停止</s-btn>
      </div>
    </div>
  </n-modal>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, reactive, ref, watch } from 'vue';

import { useDownloadStore } from '@/store/modules/download';
import { isCapacitorNative } from '@/services/offlineDownload';
import {
  fetchRandomSongsByStyle,
  fetchStyleOptions,
  RECOMMEND_STYLE_FALLBACK
} from '@/services/recommendCache';
import { isElectron } from '@/utils';
import {
  clearWebRuntimeCache,
  formatCacheBytes,
  getWebCacheUsage,
  maybeAutoCleanWebCache,
  type WebCacheUsage
} from '@/utils/webCache';

import { SETTINGS_DATA_KEY, SETTINGS_MESSAGE_KEY } from '../keys';
import SBtn from '../SBtn.vue';
import SettingItem from '../SettingItem.vue';
import SettingSection from '../SettingSection.vue';
import SSelect from '../SSelect.vue';

const emptyUsage: WebCacheUsage = {
  imagesBytes: 0,
  imageCount: 0,
  urlBytes: 0,
  lyricBytes: 0,
  totalBytes: 0
};

const setData = inject(SETTINGS_DATA_KEY)!;
const message = inject(SETTINGS_MESSAGE_KEY)!;

const downloadStore = useDownloadStore();

const usage = ref<WebCacheUsage>({ ...emptyUsage });
const cleaning = ref(false);

/** 本地数据（localStorage 全量，UTF-16 每字符 2 字节） */
const storageBytes = ref(0);

/** 离线歌曲占用合计 */
const offlineBytes = computed(() =>
  downloadStore.offlineList.reduce((acc, r) => acc + (r.size || 0), 0)
);

const cacheLimitOptions = [
  { label: '256 MB', value: 256 },
  { label: '512 MB', value: 512 },
  { label: '1 GB', value: 1024 },
  { label: '2 GB', value: 2048 },
  { label: '4 GB', value: 4096 },
  { label: '8 GB', value: 8192 }
];

const cacheLimitModel = computed({
  get: () => Number(setData.value.webCacheLimitMB) || 1024,
  set: (value: number) => {
    setData.value = { ...setData.value, webCacheLimitMB: value };
  }
});

const autoCleanModel = computed({
  get: () => setData.value.webCacheAutoClean !== false,
  set: (value: boolean) => {
    setData.value = { ...setData.value, webCacheAutoClean: value };
  }
});

const limitText = computed(() => `${cacheLimitModel.value} MB`);

const usagePercent = computed(() => {
  const limitBytes = cacheLimitModel.value * 1024 * 1024;
  if (limitBytes <= 0) return 0;
  return Math.min(100, Math.round((usage.value.totalBytes / limitBytes) * 100));
});

const localStorageTotalBytes = (): number => {
  try {
    let total = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      const raw = localStorage.getItem(key);
      // key + 值都计入，UTF-16 每字符 2 字节
      total += (key.length + (raw?.length ?? 0)) * 2;
    }
    return total;
  } catch {
    return 0;
  }
};

const refreshUsage = async () => {
  try {
    usage.value = await getWebCacheUsage();
    usage.value.totalBytes += offlineBytes.value;
    storageBytes.value = localStorageTotalBytes();
    // 本地数据并入总量（离线歌曲已并入）
    usage.value.totalBytes += storageBytes.value;
  } catch (error) {
    console.warn('[缓存] 统计失败:', error);
  }
};

// 离线列表变化时同步刷新占用（下载完成/删除后）
watch(
  () => downloadStore.offlineList.length,
  () => void refreshUsage()
);

const handleClearNow = async () => {
  if (cleaning.value) return;
  cleaning.value = true;
  try {
    await clearWebRuntimeCache();
    await refreshUsage();
    message.success('缓存清理完成');
  } catch (error) {
    console.error('[缓存] 清理失败:', error);
    message.error('缓存清理失败，请重试');
  } finally {
    cleaning.value = false;
  }
};

// 达到上限自动清理：修改上限/开关或进入页面时检查一次
watch([cacheLimitModel, autoCleanModel], async () => {
  const cleaned = await maybeAutoCleanWebCache(cacheLimitModel.value, autoCleanModel.value);
  if (cleaned) {
    message.success('缓存已达到上限，已自动清理');
  }
  await refreshUsage();
});

onMounted(refreshUsage);

// ==================== 随机推荐缓存 ====================
/** 正式下载 / 推荐缓存分组统计 */
const normalList = computed(() => downloadStore.offlineList.filter((r) => !r.isCache));
const cacheList = computed(() => downloadStore.offlineList.filter((r) => r.isCache));
const normalCount = computed(() => normalList.value.length);
const cacheCount = computed(() => cacheList.value.length);
const normalBytes = computed(() => normalList.value.reduce((acc, r) => acc + (r.size || 0), 0));
const cacheBytes = computed(() => cacheList.value.reduce((acc, r) => acc + (r.size || 0), 0));

const recommendModalVisible = ref(false);
const styleOptions = ref<Array<{ label: string; value: string }>>(
  RECOMMEND_STYLE_FALLBACK.map((s) => ({ label: s, value: s }))
);
const selectedStyle = ref('');
const countOptions = [5, 10, 20, 30, 50].map((n) => ({ label: `${n} 首`, value: n }));
const selectedCount = ref(10);

/** 缓存任务运行状态（弹窗内展示进度；停止标志用 cancelFlag） */
const cacheTask = reactive({
  running: false,
  total: 0,
  done: 0,
  success: 0,
  failed: 0,
  currentName: ''
});
let cancelFlag = false;

const cachePercent = computed(() =>
  cacheTask.total === 0 ? 0 : Math.round((cacheTask.done / cacheTask.total) * 100)
);

const openRecommendModal = async () => {
  recommendModalVisible.value = true;
  // 懒加载风格选项（首次打开拉取歌单分类）
  if (styleOptions.value.length === RECOMMEND_STYLE_FALLBACK.length) {
    const names = await fetchStyleOptions();
    styleOptions.value = names.map((s) => ({ label: s, value: s }));
  }
};

const startRecommendCache = async () => {
  if (!selectedStyle.value || cacheTask.running) return;
  cancelFlag = false;
  cacheTask.running = true;
  cacheTask.total = selectedCount.value;
  cacheTask.done = 0;
  cacheTask.success = 0;
  cacheTask.failed = 0;
  cacheTask.currentName = '正在随机挑选歌曲…';
  try {
    const songs = await fetchRandomSongsByStyle(selectedStyle.value, selectedCount.value);
    if (songs.length === 0) {
      message.error('没有随机到可用歌曲，请重试');
      return;
    }
    cacheTask.total = songs.length;
    for (const song of songs) {
      if (cancelFlag) break;
      cacheTask.currentName = `${song.name || '未知'} - ${
        song.ar?.map((a: { name: string }) => a.name).join('/') || ''
      }`;
      try {
        const ok = await downloadStore.offlineDownload(song, { asCache: true });
        if (ok) cacheTask.success++;
        else cacheTask.failed++;
      } catch (error) {
        console.warn('[推荐缓存] 单曲缓存失败:', song.name, error);
        cacheTask.failed++;
      }
      cacheTask.done++;
    }
    if (cancelFlag) {
      message.info(`已停止：成功缓存 ${cacheTask.success} 首`);
    } else if (cacheTask.failed === 0) {
      message.success(`已缓存 ${cacheTask.success} 首到 Download/Music/cache`);
    } else {
      message.warning(`缓存完成：成功 ${cacheTask.success} 首，失败 ${cacheTask.failed} 首`);
    }
    recommendModalVisible.value = false;
  } catch (error) {
    console.error('[推荐缓存] 任务失败:', error);
    message.error('随机推荐缓存失败，请检查网络后重试');
  } finally {
    cacheTask.running = false;
  }
};

const cancelRecommendCache = () => {
  cancelFlag = true;
};

onUnmounted(() => {
  cancelFlag = true;
});
</script>
