<template>
  <setting-section :title="t('settings.sections.system')">
    <setting-item
      :title="t('settings.system.diskCache')"
      :description="t('settings.system.diskCacheDesc')"
    >
      <n-switch v-model:value="setData.enableDiskCache">
        <template #checked>{{ t('common.on') }}</template>
        <template #unchecked>{{ t('common.off') }}</template>
      </n-switch>
    </setting-item>

    <!-- 随机推荐缓存（仅安卓 App 内） -->
    <setting-item
      v-if="isCapacitorNative"
      :title="t('settings.system.recommendCache')"
      :description="t('settings.system.recommendCacheDesc')"
    >
      <template #action>
        <s-btn :disabled="!diskCacheEnabled || cacheTask.running" @click="openRecommendModal">
          <i class="ri-shuffle-line mr-1" />{{ t('settings.system.recommendCacheBtn') }}
        </s-btn>
      </template>
    </setting-item>

    <setting-item
      :title="t('settings.system.cacheDirectory')"
      :description="cacheDirectoryText"
    >
      <template v-if="isElectron" #action>
        <div class="flex items-center gap-2 max-md:flex-wrap">
          <s-btn @click="selectCacheDirectory">
            {{ t('settings.system.selectDirectory') }}
          </s-btn>
          <s-btn @click="openCacheDirectory">
            {{ t('settings.system.openDirectory') }}
          </s-btn>
        </div>
      </template>
    </setting-item>

    <setting-item
      :title="t('settings.system.cacheMaxSize')"
      :description="t('settings.system.cacheMaxSizeDesc')"
    >
      <template #action>
        <s-input
          v-model="setData.diskCacheMaxSizeMB"
          type="number"
          :min="256"
          :max="102400"
          :step="256"
          suffix="MB"
          width="w-[220px] max-md:w-48"
        />
      </template>
    </setting-item>

    <setting-item
      :title="t('settings.system.cleanupPolicy')"
      :description="t('settings.system.cleanupPolicyDesc')"
    >
      <s-select
        v-model="setData.diskCacheCleanupPolicy"
        :options="cleanupPolicyOptions"
        width="w-40"
      />
    </setting-item>

    <setting-item
      :title="t('settings.system.cacheStatus')"
      :description="
        t('settings.system.cacheStatusDesc', {
          used: formatBytes(diskCacheStats.totalSizeBytes),
          limit: `${setData.diskCacheMaxSizeMB || diskCacheStats.maxSizeMB || 0} MB`
        })
      "
    >
      <template #action>
        <div class="flex items-center gap-3 max-md:flex-wrap">
          <div class="w-40 max-md:w-32">
            <n-progress type="line" :percentage="diskCacheUsagePercent" />
          </div>
          <span class="text-xs text-neutral-500">
            {{
              t('settings.system.cacheStatusDetail', {
                musicCount: diskCacheStats.musicFiles,
                lyricCount: diskCacheStats.lyricFiles
              })
            }}
          </span>
          <s-btn @click="refreshDiskCacheStats(false)">{{ t('common.refresh') }}</s-btn>
        </div>
      </template>
    </setting-item>

    <setting-item
      :title="t('settings.system.manageDiskCache')"
      :description="t('settings.system.manageDiskCacheDesc')"
    >
      <template #action>
        <div class="flex items-center gap-2 max-md:flex-wrap">
          <s-btn @click="clearDiskCacheByScope('music')">
            {{ t('settings.system.clearMusicCache') }}
          </s-btn>
          <s-btn @click="clearDiskCacheByScope('lyrics')">
            {{ t('settings.system.clearLyricCache') }}
          </s-btn>
          <s-btn variant="danger" @click="clearDiskCacheByScope('all')">
            {{ t('settings.system.clearAllCache') }}
          </s-btn>
        </div>
      </template>
    </setting-item>

    <setting-item :title="t('settings.system.cache')" :description="t('settings.system.cacheDesc')">
      <s-btn @click="showClearCacheModal = true">{{ t('settings.system.cacheDesc') }}</s-btn>
    </setting-item>

    <setting-item
      v-if="isElectron"
      :title="t('settings.system.restart')"
      :description="t('settings.system.restartDesc')"
    >
      <s-btn @click="restartApp">{{ t('settings.system.restart') }}</s-btn>
    </setting-item>

    <clear-cache-settings v-model:show="showClearCacheModal" @confirm="clearCache" />

    <!-- 随机推荐缓存弹窗：选风格 + 数量 -->
    <n-modal
      v-model:show="recommendModalVisible"
      preset="card"
      :title="t('settings.system.recommendCache')"
      class="w-[22rem] max-w-[92vw]"
      :mask-closable="!cacheTask.running"
      :closable="!cacheTask.running"
    >
      <div class="space-y-4">
        <template v-if="!cacheTask.running">
          <div>
            <p class="text-sm font-medium mb-1.5">{{ t('settings.system.recommendStyle') }}</p>
            <s-select
              v-model="selectedStyle"
              :options="styleOptions"
              width="w-full"
              :placeholder="t('settings.system.recommendSelectStyle')"
            />
            <p class="text-xs text-neutral-400 mt-1.5">
              {{ t('settings.system.recommendStyleHint') }}
            </p>
          </div>
          <div>
            <p class="text-sm font-medium mb-1.5">{{ t('settings.system.recommendCount') }}</p>
            <s-select v-model="selectedCount" :options="countOptions" width="w-full" />
          </div>
        </template>

        <template v-else>
          <div class="space-y-2">
            <p class="text-sm">
              {{ t('settings.system.recommendProgress', { done: cacheTask.done + 1, total: cacheTask.total }) }}
            </p>
            <p class="text-xs text-neutral-500 dark:text-neutral-400 truncate">
              {{ cacheTask.currentName }}
            </p>
            <n-progress type="line" :percentage="cachePercent" :show-indicator="false" />
            <p class="text-xs text-neutral-400">
              {{ t('settings.system.recommendSuccess', { success: cacheTask.success }) }}<template v-if="cacheTask.failed > 0">
                · {{ t('settings.system.recommendFailed', { failed: cacheTask.failed }) }}</template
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
            {{ t('common.cancel') }}
          </s-btn>
          <s-btn v-if="!cacheTask.running" @click="startRecommendCache">
            {{ t('settings.system.recommendStart') }}
          </s-btn>
          <s-btn v-else variant="danger" @click="cancelRecommendCache">{{ t('common.stop') }}</s-btn>
        </div>
      </div>
    </n-modal>
  </setting-section>
</template>

<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core';
import { computed, inject, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import ClearCacheSettings from '@/components/settings/ClearCacheSettings.vue';
import { useDownloadStore } from '@/store/modules/download';
import { isCapacitorNative } from '@/services/offlineDownload';
import {
  fetchRandomSongsByStyle,
  fetchRandomSongsFromRecommend,
  fetchStyleOptions,
  RECOMMEND_STYLE_FALLBACK
} from '@/services/recommendCache';
import { useSettingsStore } from '@/store/modules/settings';
import { isElectron } from '@/utils';
import { clearAppCache } from '@/utils/clearAppCache';
import { openDirectory, selectDirectory } from '@/utils/fileOperation';
import {
  clearPlatformCache,
  enforcePlatformCacheLimit,
  getPlatformCacheStats,
  type DiskCacheScope,
  type PlatformCacheStats
} from '@/utils/platformCache';

import { SETTINGS_DATA_KEY, SETTINGS_DIALOG_KEY, SETTINGS_MESSAGE_KEY } from '../keys';
import SBtn from '../SBtn.vue';
import SettingItem from '../SettingItem.vue';
import SettingSection from '../SettingSection.vue';
import SInput from '../SInput.vue';
import SSelect from '../SSelect.vue';

type DiskCacheCleanupPolicy = 'lru' | 'fifo';
type CacheSwitchAction = 'migrate' | 'destroy' | 'keep';

type DiskCacheConfig = {
  enabled: boolean;
  directory: string;
  maxSizeMB: number;
  cleanupPolicy: DiskCacheCleanupPolicy;
};

type SwitchCacheDirectoryResult = {
  success: boolean;
  config: DiskCacheConfig;
  migratedFiles: number;
  destroyedFiles: number;
};

const { t } = useI18n();
const setData = inject(SETTINGS_DATA_KEY)!;
const message = inject(SETTINGS_MESSAGE_KEY)!;
const dialog = inject(SETTINGS_DIALOG_KEY)!;

const showClearCacheModal = ref(false);
const diskCacheStats = ref<PlatformCacheStats>({
  enabled: true,
  directory: '',
  maxSizeMB: 4096,
  cleanupPolicy: 'lru',
  totalSizeBytes: 0,
  musicSizeBytes: 0,
  lyricSizeBytes: 0,
  totalFiles: 0,
  musicFiles: 0,
  lyricFiles: 0,
  usage: 0
});
const applyingDiskCacheConfig = ref(false);
const switchingCacheDirectory = ref(false);

/** 缓存目录描述（三端各自的实际存储位置） */
const cacheDirectoryText = computed(() => {
  if (isElectron) {
    return setData.value.diskCacheDir || t('settings.system.cacheDirectoryDesc');
  }
  if (isCapacitorNative) {
    return t('settings.system.cacheDirectoryAndroid');
  }
  return t('settings.system.cacheDirectoryWeb');
});

const cleanupPolicyOptions = computed(() => [
  { label: t('settings.system.cleanupPolicyOptions.lru'), value: 'lru' },
  { label: t('settings.system.cleanupPolicyOptions.fifo'), value: 'fifo' }
]);

const diskCacheUsagePercent = computed(() =>
  Math.min(100, Math.max(0, Math.round((diskCacheStats.value.usage || 0) * 100)))
);

/** 磁盘缓存开关（关闭时禁用随机推荐缓存入口） */
const diskCacheEnabled = computed(() => setData.value.enableDiskCache !== false);

// ==================== 随机推荐缓存（安卓/Web） ====================
const downloadStore = useDownloadStore();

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
  if (cacheTask.running) return;
  cancelFlag = false;
  cacheTask.running = true;
  cacheTask.total = selectedCount.value;
  cacheTask.done = 0;
  cacheTask.success = 0;
  cacheTask.failed = 0;
  cacheTask.currentName = t('settings.system.recommendPicking');
  try {
    // 选了风格 → 按风格随机歌单；未选 → 从「推荐音乐」随机
    const songs = selectedStyle.value
      ? await fetchRandomSongsByStyle(selectedStyle.value, selectedCount.value)
      : await fetchRandomSongsFromRecommend(selectedCount.value);
    if (songs.length === 0) {
      message.error(t('settings.system.recommendNoSongs'));
      return;
    }
    cacheTask.total = songs.length;
    for (const song of songs) {
      if (cancelFlag) break;
      cacheTask.currentName = `${song.name || t('settings.system.recommendUnknown')} - ${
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
      message.info(t('settings.system.recommendStopped', { success: cacheTask.success }));
    } else if (cacheTask.failed === 0) {
      message.success(t('settings.system.recommendDone', { success: cacheTask.success }));
    } else {
      message.warning(
        t('settings.system.recommendDoneWithFail', {
          success: cacheTask.success,
          failed: cacheTask.failed
        })
      );
    }
    recommendModalVisible.value = false;
  } catch (error) {
    console.error('[推荐缓存] 任务失败:', error);
    message.error(t('settings.system.recommendError'));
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

const formatBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
};

const refreshDiskCacheStats = async (silent: boolean = true) => {
  try {
    const stats = await getPlatformCacheStats();
    if (stats) {
      diskCacheStats.value = stats;
    }
  } catch (error) {
    console.error('读取缓存统计失败:', error);
    if (!silent) {
      message.error(t('settings.system.messages.diskCacheStatsLoadFailed'));
    }
  }
};

/** Electron：从主进程读磁盘缓存配置回填 UI */
const loadDiskCacheConfig = async () => {
  if (!isElectron) return;
  try {
    const config = (await window.electron.ipcRenderer.invoke(
      'get-disk-cache-config'
    )) as DiskCacheConfig;
    if (config) {
      setData.value = {
        ...setData.value,
        enableDiskCache: config.enabled,
        diskCacheDir: config.directory,
        diskCacheMaxSizeMB: config.maxSizeMB,
        diskCacheCleanupPolicy: config.cleanupPolicy
      };
    }
  } catch (error) {
    console.error('读取磁盘缓存配置失败:', error);
  }
};

/** Electron：把 UI 配置写回主进程磁盘缓存 */
const applyDiskCacheConfig = async () => {
  if (!isElectron || applyingDiskCacheConfig.value) return;

  applyingDiskCacheConfig.value = true;
  try {
    const maxSizeMB = Math.max(
      256,
      Math.floor(Number(setData.value.diskCacheMaxSizeMB || 4096))
    );
    const updated = (await window.electron.ipcRenderer.invoke('set-disk-cache-config', {
      enabled: setData.value.enableDiskCache !== false,
      directory: String(setData.value.diskCacheDir || ''),
      maxSizeMB,
      cleanupPolicy: setData.value.diskCacheCleanupPolicy === 'fifo' ? 'fifo' : 'lru'
    })) as DiskCacheConfig;

    if (updated) {
      setData.value = {
        ...setData.value,
        enableDiskCache: updated.enabled,
        diskCacheDir: updated.directory,
        diskCacheMaxSizeMB: updated.maxSizeMB,
        diskCacheCleanupPolicy: updated.cleanupPolicy
      };
    }
    await refreshDiskCacheStats();
  } catch (error) {
    console.error('更新磁盘缓存配置失败:', error);
  } finally {
    applyingDiskCacheConfig.value = false;
  }
};

const applyDiskCacheConfigElectronDebounced = useDebounceFn(() => {
  void applyDiskCacheConfig();
}, 500);

/** 非 Electron：立即写 store 并按新上限/策略执行一次清理（配置持久化由 setSetData 负责） */
const applyLocalCacheConfig = async () => {
  applyingDiskCacheConfig.value = true;
  try {
    // 设置页的 saveSettings 是防抖写 store，这里先直接写入，保证清理逻辑读到新值
    useSettingsStore().setSetData({
      enableDiskCache: setData.value.enableDiskCache !== false,
      diskCacheMaxSizeMB: Math.max(
        256,
        Math.floor(Number(setData.value.diskCacheMaxSizeMB || 4096))
      ),
      diskCacheCleanupPolicy: setData.value.diskCacheCleanupPolicy === 'fifo' ? 'fifo' : 'lru'
    });
    await enforcePlatformCacheLimit();
    await refreshDiskCacheStats();
  } catch (error) {
    console.error('更新缓存配置失败:', error);
  } finally {
    applyingDiskCacheConfig.value = false;
  }
};

const applyDiskCacheConfigDebounced = useDebounceFn(() => {
  void applyLocalCacheConfig();
}, 500);

// Electron：配置变化写主进程；非 Electron：写 setData 并即时生效
watch(
  () => [
    setData.value.enableDiskCache,
    setData.value.diskCacheDir,
    setData.value.diskCacheMaxSizeMB,
    setData.value.diskCacheCleanupPolicy
  ],
  () => {
    if (applyingDiskCacheConfig.value || switchingCacheDirectory.value) return;
    if (isElectron) {
      applyDiskCacheConfigElectronDebounced();
      return;
    }
    applyDiskCacheConfigDebounced();
  }
);

const askCacheSwitchMigrate = (): Promise<boolean> => {
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (value: boolean) => {
      if (resolved) return;
      resolved = true;
      resolve(value);
    };

    dialog.warning({
      title: t('settings.system.switchDirectoryMigrateTitle'),
      content: t('settings.system.switchDirectoryMigrateContent'),
      positiveText: t('settings.system.switchDirectoryMigrateConfirm'),
      negativeText: t('settings.system.switchDirectoryKeepOld'),
      onPositiveClick: () => finish(true),
      onNegativeClick: () => finish(false),
      onClose: () => finish(false)
    });
  });
};

const askCacheSwitchDestroy = (): Promise<boolean> => {
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (value: boolean) => {
      if (resolved) return;
      resolved = true;
      resolve(value);
    };

    dialog.warning({
      title: t('settings.system.switchDirectoryDestroyTitle'),
      content: t('settings.system.switchDirectoryDestroyContent'),
      positiveText: t('settings.system.switchDirectoryDestroyConfirm'),
      negativeText: t('settings.system.switchDirectoryKeepOld'),
      onPositiveClick: () => finish(true),
      onNegativeClick: () => finish(false),
      onClose: () => finish(false)
    });
  });
};

const selectCacheDirectory = async () => {
  if (!window.electron) return;

  const selectedPath = await selectDirectory(message);
  if (!selectedPath) return;

  const currentDirectory = setData.value.diskCacheDir || diskCacheStats.value.directory;
  if (currentDirectory && selectedPath === currentDirectory) {
    return;
  }

  let action: CacheSwitchAction = 'keep';
  if (currentDirectory && diskCacheStats.value.totalFiles > 0) {
    const shouldMigrate = await askCacheSwitchMigrate();
    if (shouldMigrate) {
      action = 'migrate';
    } else {
      const shouldDestroy = await askCacheSwitchDestroy();
      action = shouldDestroy ? 'destroy' : 'keep';
    }
  }

  switchingCacheDirectory.value = true;
  try {
    const result = (await window.electron.ipcRenderer.invoke('switch-disk-cache-directory', {
      directory: selectedPath,
      action
    })) as SwitchCacheDirectoryResult;

    if (!result?.success) {
      message.error(t('settings.system.messages.switchDirectoryFailed'));
      return;
    }

    setData.value = {
      ...setData.value,
      enableDiskCache: result.config.enabled,
      diskCacheDir: result.config.directory,
      diskCacheMaxSizeMB: result.config.maxSizeMB,
      diskCacheCleanupPolicy: result.config.cleanupPolicy
    };
    await refreshDiskCacheStats();

    if (action === 'migrate') {
      message.success(
        t('settings.system.messages.switchDirectoryMigrated', { count: result.migratedFiles })
      );
      return;
    }
    if (action === 'destroy') {
      message.success(
        t('settings.system.messages.switchDirectoryDestroyed', { count: result.destroyedFiles })
      );
      return;
    }
    message.success(t('settings.system.messages.switchDirectorySuccess'));
  } catch (error) {
    console.error('切换缓存目录失败:', error);
    message.error(t('settings.system.messages.switchDirectoryFailed'));
  } finally {
    switchingCacheDirectory.value = false;
  }
};

const openCacheDirectory = () => {
  const targetPath = setData.value.diskCacheDir || diskCacheStats.value.directory;
  openDirectory(targetPath, message);
};

const clearDiskCacheByScope = async (scope: DiskCacheScope) => {
  try {
    const success = await clearPlatformCache(scope);
    if (success) {
      await refreshDiskCacheStats();
      message.success(t('settings.system.messages.diskCacheClearSuccess'));
      return;
    }
    message.error(t('settings.system.messages.diskCacheClearFailed'));
  } catch (error) {
    console.error('手动清理缓存失败:', error);
    message.error(t('settings.system.messages.diskCacheClearFailed'));
  }
};

const clearCache = async (selectedCacheTypes: string[]) => {
  await clearAppCache(selectedCacheTypes);
  await refreshDiskCacheStats();
  message.success(t('settings.system.messages.clearSuccess'));
};

const restartApp = () => {
  window.electron.ipcRenderer.send('restart');
};

onMounted(async () => {
  await loadDiskCacheConfig();
  await refreshDiskCacheStats();
});
</script>
