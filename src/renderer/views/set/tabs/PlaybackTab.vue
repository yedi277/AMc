<template>
  <div>
    <setting-section :title="t('settings.sections.playback')">
      <setting-item
        :title="t('settings.playback.quality')"
        :description="t('settings.playback.qualityDesc')"
      >
        <s-select
          v-model="setData.musicQuality"
          :options="qualityOptions"
          width="w-40 max-md:w-full"
        />
      </setting-item>

      <setting-item
        v-if="platform === 'darwin'"
        :title="t('settings.playback.showStatusBar')"
        :description="t('settings.playback.showStatusBarContent')"
      >
        <n-switch v-model:value="setData.showTopAction">
          <template #checked>{{ t('common.on') }}</template>
          <template #unchecked>{{ t('common.off') }}</template>
        </n-switch>
      </setting-item>

      <setting-item
        :title="t('settings.playback.autoPlay')"
        :description="t('settings.playback.autoPlayDesc')"
      >
        <n-switch v-model:value="setData.autoPlay">
          <template #checked>{{ t('common.on') }}</template>
          <template #unchecked>{{ t('common.off') }}</template>
        </n-switch>
      </setting-item>

      <setting-item :title="t('settings.playback.singleSongPlayMode')">
        <s-select
          v-model="setData.singleSongPlayMode"
          :options="singleSongPlayModeOptions"
          width="w-64 max-md:w-full"
        />
      </setting-item>

      <!-- 本地音乐播放列表范围：按分组（单独文件夹）或全库（累计文件夹） -->
      <setting-item
        :title="t('settings.playback.localMusicPlaylistByGroup')"
        :description="t('settings.playback.localMusicPlaylistByGroupDesc')"
      >
        <n-switch v-model:value="setData.localMusicPlaylistByGroup">
          <template #checked>{{ t('common.on') }}</template>
          <template #unchecked>{{ t('common.off') }}</template>
        </n-switch>
      </setting-item>

      <!-- 纯净模式常驻开关：为播放页的隐式悬停唤出提供显式退出入口（#758） -->
      <setting-item
        :title="t('settings.playback.pureMode')"
        :description="t('settings.playback.pureModeDesc')"
      >
        <n-switch v-model:value="pureModeEnabled">
          <template #checked>{{ t('common.on') }}</template>
          <template #unchecked>{{ t('common.off') }}</template>
        </n-switch>
      </setting-item>

      <!-- 离线下载开关（Capacitor App 环境）：默认关闭 -->
      <setting-item
        v-if="!isElectron"
        :title="t('settings.playback.offlineDownload')"
        :description="t('settings.playback.offlineDownloadDesc')"
      >
        <n-switch :value="setData.offlineDownload === true" @update:value="setData.offlineDownload = $event">
          <template #checked>{{ t('common.on') }}</template>
          <template #unchecked>{{ t('common.off') }}</template>
        </n-switch>
      </setting-item>

      <!-- 后台播放开关（Capacitor App 环境）：默认开启，锁屏后音乐不中断 -->
      <setting-item
        v-if="isBackgroundAudioSupported()"
        :title="t('settings.playback.backgroundPlay')"
        :description="t('settings.playback.backgroundPlayDesc')"
      >
        <n-switch :value="setData.backgroundPlay !== false" @update:value="handleBackgroundPlayChange">
          <template #checked>{{ t('common.on') }}</template>
          <template #unchecked>{{ t('common.off') }}</template>
        </n-switch>
      </setting-item>

      <!-- 媒体卡片常驻（Capacitor App 环境）：默认关闭，开启后启动即恢复上次歌曲的媒体卡 -->
      <setting-item
        v-if="isBackgroundAudioSupported()"
        :title="t('settings.playback.mediaCardKeepAlive')"
        :description="t('settings.playback.mediaCardKeepAliveDesc')"
      >
        <n-switch
          :value="setData.mediaCardKeepAlive === true"
          @update:value="handleMediaCardKeepAliveChange"
        >
          <template #checked>{{ t('common.on') }}</template>
          <template #unchecked>{{ t('common.off') }}</template>
        </n-switch>
      </setting-item>

      <setting-item
        v-if="isElectron"
        :title="t('settings.playback.audioDevice')"
        :description="t('settings.playback.audioDeviceDesc')"
      >
        <audio-device-settings />
      </setting-item>
    </setting-section>

    <!-- 支持正版卡片仅在桌面端显示，安卓/网页端不占空间 -->
    <div
      v-if="isElectron"
      class="mt-6 p-4 rounded-2xl bg-white dark:bg-neutral-900 border border-gray-100 dark:border-gray-800"
    >
      <div class="text-sm font-medium text-gray-500 mb-3">支持正版</div>
      <div class="text-base text-gray-900 dark:text-white mb-4">
        大家还是需要支持正版，本软件只做开源探讨。各大音乐会员购买链接：
      </div>
      <div class="flex gap-3 flex-wrap">
        <a
          v-for="link in memberLinks"
          :key="link.url"
          class="px-4 py-2 rounded-xl bg-gray-50 dark:bg-black/20 text-primary hover:text-green-500 transition-colors"
          :href="link.url"
          target="_blank"
        >
          {{ link.name }} <i class="ri-external-link-line ml-1"></i>
        </a>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import AudioDeviceSettings from '@/components/settings/AudioDeviceSettings.vue';
import {
  disableBackgroundAudio,
  enableBackgroundAudio,
  isBackgroundAudioSupported,
  requestBatteryExemption,
  setMediaCardKeepAlive
} from '@/services/backgroundAudio';
import { isElectron } from '@/utils';
import { LYRIC_CONFIG_CHANGE_EVENT, readLyricConfig, writeLyricConfig } from '@/utils/lyricConfig';

import { SETTINGS_DATA_KEY } from '../keys';
import SettingItem from '../SettingItem.vue';
import SettingSection from '../SettingSection.vue';
import SSelect from '../SSelect.vue';

const memberLinks = [
  { name: '网易云音乐会员', url: 'https://music.163.com/store/vip' },
  { name: 'QQ音乐会员', url: 'https://y.qq.com/portal/vipportal/' },
  { name: '酷狗音乐会员', url: 'https://vip.kugou.com/' }
];

const { t } = useI18n();
const setData = inject(SETTINGS_DATA_KEY)!;
const platform = window.electron ? window.electron.ipcRenderer.sendSync('get-platform') : 'web';

// 纯净模式开关：与播放页共享 localStorage 配置，通过自定义事件双向实时同步
const pureModeEnabled = ref(readLyricConfig().pureModeEnabled);

const handleLyricConfigChange = () => {
  pureModeEnabled.value = readLyricConfig().pureModeEnabled;
};

onMounted(() => {
  window.addEventListener(LYRIC_CONFIG_CHANGE_EVENT, handleLyricConfigChange);
});

onBeforeUnmount(() => {
  window.removeEventListener(LYRIC_CONFIG_CHANGE_EVENT, handleLyricConfigChange);
});

watch(pureModeEnabled, (value) => {
  writeLyricConfig({ ...readLyricConfig(), pureModeEnabled: value });
});

const qualityOptions = computed(() => [
  { label: t('settings.playback.qualityOptions.standard'), value: 'standard' },
  { label: t('settings.playback.qualityOptions.higher'), value: 'higher' },
  { label: t('settings.playback.qualityOptions.exhigh'), value: 'exhigh' },
  { label: t('settings.playback.qualityOptions.lossless'), value: 'lossless' },
  { label: t('settings.playback.qualityOptions.hires'), value: 'hires' },
  { label: t('settings.playback.qualityOptions.jyeffect'), value: 'jyeffect' },
  { label: t('settings.playback.qualityOptions.sky'), value: 'sky' },
  { label: t('settings.playback.qualityOptions.dolby'), value: 'dolby' },
  { label: t('settings.playback.qualityOptions.jymaster'), value: 'jymaster' }
]);

// 后台播放开关：默认开启（backgroundPlay 未设置视为开启）
// 开启时顺带请求电池优化豁免（已在名单内则系统不弹窗）
const handleBackgroundPlayChange = (value: boolean) => {
  setData.value.backgroundPlay = value;
  if (value) {
    enableBackgroundAudio();
    requestBatteryExemption();
  } else {
    disableBackgroundAudio();
  }
};

// 媒体卡片常驻开关：开启立即按最近歌曲恢复媒体卡（暂停态可续播），
// 关闭时未播放则移除卡片，播放中保留不打断
const handleMediaCardKeepAliveChange = (value: boolean) => {
  setData.value.mediaCardKeepAlive = value;
  setMediaCardKeepAlive(value);
};

const singleSongPlayModeOptions = computed(() => [
  { label: t('settings.playback.singleSongPlayModeOptions.replace'), value: 'replace' },
  { label: t('settings.playback.singleSongPlayModeOptions.add'), value: 'add' }
]);
</script>
