<template>
  <setting-section v-if="!isElectron" title="缓存管理">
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
        </div>
      </template>
    </setting-item>

    <setting-item title="占用明细" description="缓存上限与清理策略在「系统管理」页的磁盘缓存设置中调整">
      <template #action>
        <div class="text-xs text-neutral-500 dark:text-neutral-400 space-y-0.5">
          <p>已下载 {{ normalCount }} 首 · {{ formatCacheBytes(normalBytes) }}</p>
          <p>缓存歌曲 {{ cacheCount }} 首 · {{ formatCacheBytes(cacheBytes) }}</p>
          <p>图片 {{ usage.imageCount }} 张 · {{ formatCacheBytes(usage.imagesBytes) }}</p>
          <p>本地数据 · {{ formatCacheBytes(storageBytes) }}</p>
        </div>
      </template>
    </setting-item>
  </setting-section>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, ref, watch } from 'vue';

import { useDownloadStore } from '@/store/modules/download';
import { isElectron } from '@/utils';
import {
  formatCacheBytes,
  getWebCacheUsage,
  type WebCacheUsage
} from '@/utils/webCache';

import { SETTINGS_DATA_KEY } from '../keys';
import SBtn from '../SBtn.vue';
import SettingItem from '../SettingItem.vue';
import SettingSection from '../SettingSection.vue';

const emptyUsage: WebCacheUsage = {
  imagesBytes: 0,
  imageCount: 0,
  urlBytes: 0,
  lyricBytes: 0,
  totalBytes: 0
};

const setData = inject(SETTINGS_DATA_KEY)!;

const downloadStore = useDownloadStore();

const usage = ref<WebCacheUsage>({ ...emptyUsage });

/** 本地数据（localStorage 全量，UTF-16 每字符 2 字节） */
const storageBytes = ref(0);

/** 离线歌曲占用合计 */
const offlineBytes = computed(() =>
  downloadStore.offlineList.reduce((acc, r) => acc + (r.size || 0), 0)
);

const limitText = computed(
  () => `${Math.max(256, Math.floor(Number(setData.value.diskCacheMaxSizeMB) || 4096))} MB`
);

const usagePercent = computed(() => {
  const limitBytes = limitText.value ? Number(setData.value.diskCacheMaxSizeMB || 4096) * 1024 * 1024 : 0;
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

// 缓存上限/开关/策略变化时刷新统计（上限执行与提示在系统管理页的磁盘缓存设置中处理）
onMounted(refreshUsage);

// ==================== 正式下载 / 推荐缓存分组统计 ====================
const normalList = computed(() => downloadStore.offlineList.filter((r) => !r.isCache));
const cacheList = computed(() => downloadStore.offlineList.filter((r) => r.isCache));
const normalCount = computed(() => normalList.value.length);
const cacheCount = computed(() => cacheList.value.length);
const normalBytes = computed(() => normalList.value.reduce((acc, r) => acc + (r.size || 0), 0));
const cacheBytes = computed(() => cacheList.value.reduce((acc, r) => acc + (r.size || 0), 0));
</script>
