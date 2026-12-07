<template>
  <setting-section v-if="isElectron" :title="t('settings.sections.application')">
    <setting-item
      :title="t('settings.application.closeAction')"
      :description="t('settings.application.closeActionDesc')"
    >
      <s-select
        v-model="setData.closeAction"
        :options="closeActionOptions"
        width="w-40 max-md:w-full"
      />
    </setting-item>

    <setting-item
      :title="t('settings.application.autoLaunch')"
      :description="t('settings.application.autoLaunchDesc')"
    >
      <template #action>
        <div class="flex items-center gap-3 max-md:flex-wrap">
          <s-select
            v-if="setData.autoLaunchEnabled"
            v-model="setData.autoLaunchMode"
            :options="autoLaunchModeOptions"
            width="w-44 max-md:w-full"
          />
          <n-switch v-model:value="setData.autoLaunchEnabled" />
        </div>
      </template>
    </setting-item>

    <setting-item
      :title="t('settings.application.shortcut')"
      :description="t('settings.application.shortcutDesc')"
    >
      <s-btn @click="showShortcutModal = true">{{ t('common.configure') }}</s-btn>
    </setting-item>

    <setting-item v-if="isElectron" :title="t('settings.application.download')">
      <template #description>
        <n-switch v-model:value="setData.alwaysShowDownloadButton" class="mr-2">
          <template #checked>{{ t('common.show') }}</template>
          <template #unchecked>{{ t('common.hide') }}</template>
        </n-switch>
        {{ t('settings.application.downloadDesc') }}
      </template>
      <s-btn @click="router.push('/downloads')">
        {{ t('settings.application.download') }}
      </s-btn>
    </setting-item>

    <setting-item :title="t('settings.application.unlimitedDownload')">
      <template #description>
        <n-switch v-model:value="setData.unlimitedDownload" class="mr-2">
          <template #checked>{{ t('common.on') }}</template>
          <template #unchecked>{{ t('common.off') }}</template>
        </n-switch>
        {{ t('settings.application.unlimitedDownloadDesc') }}
      </template>
    </setting-item>

    <setting-item :title="t('settings.application.downloadPath')">
      <template #description>
        <span class="break-all">{{
          setData.downloadPath || t('settings.application.downloadPathDesc')
        }}</span>
      </template>
      <template #action>
        <div class="flex items-center gap-2">
          <s-btn @click="openDownloadPath">{{ t('common.open') }}</s-btn>
          <s-btn @click="selectDownloadPath">{{ t('common.modify') }}</s-btn>
        </div>
      </template>
    </setting-item>

    <setting-item
      :title="t('settings.application.fileAssociation')"
      :description="t('settings.application.fileAssociationDesc')"
    >
      <template #action>
        <div class="flex items-center gap-2">
          <s-btn :loading="associating" @click="associateAudioFiles">
            {{ t('settings.application.fileAssociationRegister') }}
          </s-btn>
          <s-btn :loading="unassociating" variant="ghost" @click="unassociateAudioFiles">
            {{ t('settings.application.fileAssociationUnregister') }}
          </s-btn>
        </div>
      </template>
    </setting-item>

    <setting-item :title="t('webdav.title')" :description="t('webdav.entryDesc')">
      <s-btn @click="showWebdavModal = true">{{ t('common.configure') }}</s-btn>
    </setting-item>

    <shortcut-settings v-model:show="showShortcutModal" @change="handleShortcutsChange" />
    <webdav-sync-setting v-model:visible="showWebdavModal" />
  </setting-section>
</template>

<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import ShortcutSettings from '@/components/settings/ShortcutSettings.vue';
import WebdavSyncSetting from '@/components/settings/WebdavSyncSetting.vue';
import { isElectron } from '@/utils';
import { openDirectory, selectDirectory } from '@/utils/fileOperation';

import { SETTINGS_DATA_KEY, SETTINGS_MESSAGE_KEY } from '../keys';
import SBtn from '../SBtn.vue';
import SettingItem from '../SettingItem.vue';
import SettingSection from '../SettingSection.vue';
import SSelect from '../SSelect.vue';

const { t } = useI18n();
const router = useRouter();
const setData = inject(SETTINGS_DATA_KEY)!;
const message = inject(SETTINGS_MESSAGE_KEY)!;

const showShortcutModal = ref(false);
const showWebdavModal = ref(false);

const closeActionOptions = computed(() => [
  { label: t('settings.application.closeOptions.ask'), value: 'ask' },
  { label: t('settings.application.closeOptions.minimize'), value: 'minimize' },
  { label: t('settings.application.closeOptions.close'), value: 'close' }
]);

// ── 开机自启：配置走 setData（settings store → config.json），主进程监听变化实时写登录启动项 ──
const autoLaunchModeOptions = computed(() => [
  { label: t('settings.application.autoLaunchModes.normal'), value: 'normal' },
  { label: t('settings.application.autoLaunchModes.hidden'), value: 'hidden' },
  { label: t('settings.application.autoLaunchModes.mini'), value: 'mini' }
]);

const selectDownloadPath = async () => {
  const path = await selectDirectory(message);
  if (path) {
    setData.value = { ...setData.value, downloadPath: path };
  }
};

const openDownloadPath = () => {
  openDirectory(setData.value.downloadPath, message);
};

// ── 文件关联（Windows 注册表 HKCU，无需管理员权限） ──
const associating = ref(false);
const unassociating = ref(false);

const associateAudioFiles = async () => {
  if (!window.electron?.ipcRenderer) return;
  associating.value = true;
  try {
    const result = await window.electron.ipcRenderer.invoke('register-file-associations');
    if (result?.error) {
      message.error(`${t('settings.application.fileAssociationFailed')}：${result.error}`);
    } else {
      message.success(
        `${t('settings.application.fileAssociationDone')}（mp3 / flac / wav / ogg / m4a / aac）`
      );
    }
  } catch (error) {
    console.error('文件关联失败:', error);
    message.error(t('settings.application.fileAssociationFailed'));
  } finally {
    associating.value = false;
  }
};

const unassociateAudioFiles = async () => {
  if (!window.electron?.ipcRenderer) return;
  unassociating.value = true;
  try {
    await window.electron.ipcRenderer.invoke('unregister-file-associations');
    message.success(t('settings.application.fileAssociationRemoved'));
  } catch (error) {
    console.error('取消文件关联失败:', error);
    message.error(t('settings.application.fileAssociationFailed'));
  } finally {
    unassociating.value = false;
  }
};

const handleShortcutsChange = (shortcuts: any) => {
  console.log('快捷键已更新:', shortcuts);
};
</script>
