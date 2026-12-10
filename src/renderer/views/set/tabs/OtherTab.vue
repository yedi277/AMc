<template>
  <div>
    <!-- 数据同步：三端都用同一套 WebDAV（安卓走原生网络栈） -->
    <setting-section :title="t('settings.sections.sync')">
      <setting-item :title="t('webdav.title')" :description="t('webdav.entryDesc')">
        <template #action>
          <s-btn @click="showWebdavModal = true">{{ t('common.configure') }}</s-btn>
        </template>
      </setting-item>
    </setting-section>

    <!-- 手机 / 网页遥控电脑：入口在这里，安卓与网页端都可见 -->
    <setting-section :title="t('settings.sections.remote')">
      <setting-item
        :title="t('settings.remote.entryTitle')"
        :description="t('settings.remote.entryDesc')"
      >
        <template #action>
          <s-btn variant="primary" @click="router.push('/remote')">
            <i class="ri-remote-control-line mr-1"></i>
            {{ t('settings.remote.entryBtn') }}
          </s-btn>
        </template>
      </setting-item>
    </setting-section>

    <webdav-sync-setting v-model:visible="showWebdavModal" />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import WebdavSyncSetting from '@/components/settings/WebdavSyncSetting.vue';

import SBtn from '../SBtn.vue';
import SettingItem from '../SettingItem.vue';
import SettingSection from '../SettingSection.vue';

const { t } = useI18n();
const router = useRouter();
const showWebdavModal = ref(false);
</script>
