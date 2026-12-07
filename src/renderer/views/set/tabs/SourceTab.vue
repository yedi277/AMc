<template>
  <div>
    <setting-section :title="t('settings.sections.source')">
      <!-- 音源配置: 专用版直接内联展开(老 WebView 弹窗打不开); 正常版用弹窗 -->
      <setting-item :title="t('settings.playback.musicSources')">
        <template #description>
          <div class="flex items-center gap-2">
            <n-switch v-model:value="setData.enableMusicUnblock">
              <template #checked>{{ t('common.on') }}</template>
              <template #unchecked>{{ t('common.off') }}</template>
            </n-switch>
            <span>{{ t('settings.playback.musicUnblockEnableDesc') }}</span>
          </div>
          <div v-if="!addrEcho && setData.enableMusicUnblock" class="mt-2 text-sm">
            <span class="text-gray-500">{{ t('settings.playback.selectedMusicSources') }}</span>
            <span v-if="musicSources.length > 0" class="text-gray-400">{{
              musicSources.join(', ')
            }}</span>
            <span v-else class="text-red-500 text-xs">{{
              t('settings.playback.noMusicSources')
            }}</span>
          </div>
        </template>
        <s-btn v-if="!addrEcho" @click="showMusicSourcesModal = true">
          {{ t('settings.playback.configureMusicSources') }}
        </s-btn>
        <div v-else class="w-full max-w-xl">
          <music-source-settings inline v-model:sources="musicSources" />
        </div>
      </setting-item>

      <!-- API 线路（非 Electron）：默认网络线路 / 备用线路(Cloudflare) / 自定义 -->
      <setting-item
        v-if="!isElectron"
        :title="t('settings.playback.apiBase')"
        :description="t('settings.playback.apiBaseDesc')"
      >
        <div class="w-96 max-md:w-full">
          <div class="flex gap-2 flex-wrap">
            <s-btn
              v-for="opt in apiLineButtons"
              :key="opt.value"
              :variant="apiLineType === opt.value ? 'primary' : 'default'"
              @click="apiLineType = opt.value"
            >
              {{ opt.label }}
            </s-btn>
          </div>

          <!-- 自定义线路: 只写不读, 输入框恒为空可直接输入; 手工自定义线路生效时以虚影显示当前地址 -->
          <div v-if="apiLineType === 'custom'" class="mt-2">
            <n-input
              v-model:value="phpUrlInput"
              :placeholder="customPlaceholder"
              clearable
              @keyup.enter="saveApiLine"
            />
            <!-- 历史记录: 手动输入过的线路, 点击即选用 -->
            <div v-if="apiHistory.length" class="mt-2">
              <p class="text-xs text-gray-400 mb-1.5">历史记录（点击选择）</p>
              <div class="flex flex-col gap-1.5 items-start">
                <div
                  v-for="h in apiHistory"
                  :key="h"
                  class="inline-flex items-center gap-1 group/history max-w-full"
                >
                  <s-btn variant="ghost" class="!px-2 !py-0.5 !text-xs max-w-[300px]" @click="applyHistoryLine(h)">
                    <span class="truncate block">{{ h }}</span>
                  </s-btn>
                  <button
                    class="w-5 h-5 rounded-full flex items-center justify-center text-neutral-300 hover:text-red-500 shrink-0"
                    title="删除该记录"
                    @click="removeHistoryLine(h)"
                  >
                    <i class="ri-close-line text-xs"></i>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2 mt-2 flex-wrap">
            <s-btn variant="primary" @click="saveApiLine">
              {{ t('settings.playback.apiBaseSave') }}
            </s-btn>
            <s-btn v-if="apiLineKind !== 'default'" @click="resetApiBase">
              {{ t('settings.playback.apiBaseReset') }}
            </s-btn>
            <span class="text-xs" :class="lineActive ? 'text-green-500' : 'text-gray-400'">
              {{ lineKindLabel }}
            </span>
          </div>
        </div>
      </setting-item>

      <!-- 环境诊断（排障用） -->
      <setting-item title="环境诊断" description="查看当前 WebView 内核版本与音源安装状态">
        <div class="text-xs text-gray-400 max-w-full break-all leading-5">
          <div>内核：{{ engineLabel }}</div>
          <div>已装插件：{{ pluginCount }} 个 / 已启用音源：{{ enabledCount }} 个</div>
        </div>
      </setting-item>
    </setting-section>

    <music-source-settings
      v-if="!addrEcho"
      v-model:show="showMusicSourcesModal"
      v-model:sources="musicSources"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import MusicSourceSettings from '@/components/settings/MusicSourceSettings.vue';
import { type Platform } from '@/types/music';
import { isElectron } from '@/utils';
import {
  addCustomApiHistory,
  getApiLineKind,
  getCustomApiBase,
  getCustomApiHistory,
  removeCustomApiHistory,
  setCustomApiBase,
  type ApiLineKind
} from '@/utils/request';

import { SETTINGS_DATA_KEY } from '../keys';
import SBtn from '../SBtn.vue';
import SettingItem from '../SettingItem.vue';
import SettingSection from '../SettingSection.vue';

const ALL_PLATFORMS: Platform[] = ['migu', 'kugou', 'kuwo', 'pyncmd'];

const { t } = useI18n();
const setData = inject(SETTINGS_DATA_KEY)!;

declare const __ADDR_ECHO__: boolean;

// 专用版(addrEcho): 音源内联展开; 正常版: 弹窗; 两版自定义线路输入框均为空值+虚影显示当前手工地址
const addrEcho = typeof __ADDR_ECHO__ !== 'undefined' ? __ADDR_ECHO__ : false;
const showMusicSourcesModal = ref(false);

// API 线路: 默认=网络线路(PHP API), 备用=Cloudflare, 自定义=手写地址
// 2026-12-07 起默认线路由 Cloudflare 换为网络线路; https 页面因混合内容限制自动走备用
const BACKUP_API_BASE = import.meta.env.VITE_API as string;

// 旧版「本地API」线路已废弃; 旧 php 标记在 getApiLineKind 里迁移为默认
let initialKind: ApiLineKind = getApiLineKind();
const apiLineType = ref<'default' | 'backup' | 'custom'>(initialKind);
const apiLineKind = ref<ApiLineKind>(initialKind);
// 输入框值恒为空(点击直接输入); 虚影仅当当前生效线路是手工自定义时显示该地址
const phpUrlInput = ref('');

const customPlaceholder = computed(() =>
  apiLineKind.value === 'custom' ? getCustomApiBase() || '输入自定义线路地址' : '输入自定义线路地址'
);

const apiLineButtons = [
  { label: '默认网络线路', value: 'default' as const },
  { label: '备用线路(Cloudflare)', value: 'backup' as const },
  { label: '自定义线路', value: 'custom' as const }
];

const lineKindLabel = computed(() => {
  switch (apiLineKind.value) {
    case 'backup':
      return '当前：备用(Cloudflare)';
    case 'custom':
      return '当前：自定义';
    default:
      return '当前：默认网络线路';
  }
});

const lineActive = computed(() => apiLineKind.value !== 'default');

const saveApiLine = () => {
  if (apiLineType.value === 'default') {
    setCustomApiBase('');
    phpUrlInput.value = '';
    apiLineKind.value = 'default';
    window.$message?.success('已恢复默认网络线路');
    return;
  }
  if (apiLineType.value === 'backup') {
    setCustomApiBase(BACKUP_API_BASE, 'backup');
    apiLineKind.value = 'backup';
    window.$message?.success('已切换备用线路(Cloudflare)，重新进入页面生效');
    return;
  }
  const url = (phpUrlInput.value || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    window.$message?.error('地址需以 http:// 或 https:// 开头');
    return;
  }
  setCustomApiBase(url, 'custom');
  addCustomApiHistory(url);
  apiHistory.value = getCustomApiHistory();
  phpUrlInput.value = '';
  apiLineKind.value = 'custom';
  window.$message?.success('自定义线路已保存，已立即生效');
};

/** 线路输入历史（最近优先）；点击即选用该地址 */
const apiHistory = ref<string[]>(getCustomApiHistory());

const applyHistoryLine = (url: string): void => {
  phpUrlInput.value = url;
  setCustomApiBase(url, 'custom');
  apiLineType.value = 'custom';
  apiLineKind.value = 'custom';
  window.$message?.success(`已选用：${url}`);
};

const removeHistoryLine = (url: string): void => {
  removeCustomApiHistory(url);
  apiHistory.value = getCustomApiHistory();
};

const resetApiBase = () => {
  setCustomApiBase('');
  phpUrlInput.value = '';
  apiLineType.value = 'default';
  apiLineKind.value = 'default';
  window.$message?.success('已恢复默认网络线路');
};

const musicSources = computed({
  get: () => {
    if (!setData.value.enabledMusicSources) return ALL_PLATFORMS;
    return setData.value.enabledMusicSources as Platform[];
  },
  set: (newValue: Platform[]) => {
    const valuesToSet = newValue.length > 0 ? [...new Set(newValue)] : ALL_PLATFORMS;
    setData.value = { ...setData.value, enabledMusicSources: valuesToSet };
  }
});

// 环境诊断: WebView 内核版本 + 音源安装状态
const engineLabel = computed(() => {
  try {
    const ua = navigator.userAgent;
    const m = ua.match(/Chrome\/(\d+)/);
    return m ? `Chrome ${m[1]}` : ua.slice(0, 80);
  } catch {
    return '未知';
  }
});

const pluginCount = computed(
  () => (setData.value.musicSourcePlugins || []).length
);

const enabledCount = computed(
  () => (setData.value.enabledMusicSources || []).length
);
</script>
