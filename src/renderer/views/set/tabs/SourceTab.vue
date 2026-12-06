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

      <!-- API 线路（非 Electron）：默认线路 / 网络线路(PHP)，地址可读写 -->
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

          <!-- 网络线路(PHP): 只写不读, 不回显不显示示例 -->
          <div v-if="apiLineType === 'php'" class="mt-2">
            <n-input
              v-model:value="phpUrlInput"
              placeholder="输入网络线路地址"
              clearable
              @keyup.enter="saveApiLine"
            />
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
  getApiLineKind,
  getCustomApiBase,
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

// 专用版(addrEcho): 音源内联展开 + API 地址可读; 正常版: 弹窗 + 地址只写不读
const addrEcho = typeof __ADDR_ECHO__ !== 'undefined' ? __ADDR_ECHO__ : false;
const showMusicSourcesModal = ref(false);

// API 线路: 两种类型按钮切换(默认/网络PHP)
// 地址栏: 专用版(__ADDR_ECHO__ 构建标记)可读——显示当前实际地址; 正常版只写不读
const DEFAULT_PHP_URL = 'http://d.527733.xyz:8000/music/api.php';

let initialKind: ApiLineKind = getApiLineKind();
// 旧版「本地API」线路已废弃: 读取到非 php 的自定义标记时自动作废回默认
if (initialKind === 'custom') {
  setCustomApiBase('');
  initialKind = 'default';
}
const apiLineType = ref<'default' | 'php'>(initialKind === 'default' ? 'default' : 'php');
const apiLineKind = ref<ApiLineKind>(initialKind);
const phpUrlInput = ref(addrEcho ? getCustomApiBase() || DEFAULT_PHP_URL : '');

const apiLineButtons = [
  { label: '默认线路', value: 'default' as const },
  { label: '网络线路(PHP)', value: 'php' as const }
];

const lineKindLabel = computed(() => {
  switch (apiLineKind.value) {
    case 'php':
    case 'custom':
      return '当前：网络(PHP)';
    default:
      return '当前：默认';
  }
});

const lineActive = computed(() => apiLineKind.value !== 'default');

const saveApiLine = () => {
  if (apiLineType.value === 'default') {
    setCustomApiBase('');
    phpUrlInput.value = '';
    apiLineKind.value = 'default';
    window.$message?.success('已恢复默认线路（Cloudflare）');
    return;
  }
  const url = (phpUrlInput.value || '').trim() || DEFAULT_PHP_URL;
  if (!/^https?:\/\//i.test(url)) {
    window.$message?.error('地址需以 http:// 或 https:// 开头');
    return;
  }
  setCustomApiBase(url, 'php');
  if (addrEcho) phpUrlInput.value = url;
  else phpUrlInput.value = '';
  apiLineKind.value = 'php';
  window.$message?.success('网络线路已保存，重新进入页面生效');
};

const resetApiBase = () => {
  setCustomApiBase('');
  phpUrlInput.value = addrEcho ? DEFAULT_PHP_URL : '';
  apiLineType.value = 'default';
  apiLineKind.value = 'default';
  window.$message?.success('已恢复默认线路（Cloudflare）');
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
