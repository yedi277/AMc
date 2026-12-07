<template>
  <setting-section v-if="isElectron" :title="t('settings.sections.network')">
    <setting-item
      :title="t('settings.network.apiPort')"
      :description="t('settings.network.apiPortDesc')"
    >
      <s-input
        v-model="setData.musicApiPort"
        type="number"
        :min="1024"
        :max="65535"
        :step="1"
        width="w-[140px] max-md:w-32"
      />
    </setting-item>

    <setting-item
      :title="t('settings.network.proxy')"
      :description="t('settings.network.proxyDesc')"
    >
      <template #action>
        <div class="flex items-center gap-2">
          <n-switch v-model:value="setData.proxyConfig.enable">
            <template #checked>{{ t('common.on') }}</template>
            <template #unchecked>{{ t('common.off') }}</template>
          </n-switch>
          <s-btn @click="showProxyModal = true">{{ t('common.configure') }}</s-btn>
        </div>
      </template>
    </setting-item>

    <setting-item
      :title="t('settings.network.realIP')"
      :description="t('settings.network.realIPDesc')"
    >
      <template #action>
        <div class="flex items-center gap-2 max-md:flex-wrap">
          <n-switch v-model:value="setData.enableRealIP">
            <template #checked>{{ t('common.on') }}</template>
            <template #unchecked>{{ t('common.off') }}</template>
          </n-switch>
          <s-input
            v-if="setData.enableRealIP"
            v-model="setData.realIP"
            placeholder="realIP"
            width="w-[200px] max-md:w-full"
            @blur="validateAndSaveRealIP"
          />
        </div>
      </template>
    </setting-item>

    <setting-item
      title="局域网 API"
      description="开启后内置的网易云 API 服务监听所选网卡，同一局域网内的设备可直接访问；关闭时仅本机可用。切换即时生效。默认全部网卡（含 IPv6），可按需只勾选部分"
    >
      <template #action>
        <n-switch
          :value="lanApi.lanApiEnabled"
          :disabled="lanApiLoading"
          @update:value="toggleLanApi"
        >
          <template #checked>开</template>
          <template #unchecked>关</template>
        </n-switch>
      </template>
    </setting-item>

    <template v-if="lanApi.lanApiEnabled">
      <setting-item
        title="监听网卡"
        description="不勾选任何网卡 = 全部网卡（双栈监听，IPv4 与 IPv6 都可用）；勾选后只监听所选地址。API 带登录态，只建议在可信网络开启，切勿暴露到公网"
      >
        <template #action>
          <div class="w-full max-w-xl max-md:w-full">
            <n-checkbox-group
              :value="lanApi.selectedAdapters"
              :disabled="lanApiLoading"
              @update:value="saveAdapters"
            >
              <div class="flex flex-col gap-2">
                <n-checkbox
                  v-for="opt in lanApi.adapters"
                  :key="opt.address"
                  :value="opt.address"
                  :disabled="lanApiLoading"
                >
                  <span class="text-sm">{{ opt.name }}</span>
                  <span class="text-xs text-neutral-500 ml-2 break-all">
                    {{ opt.address }}（{{ opt.family }}）
                  </span>
                </n-checkbox>
                <span v-if="!lanApi.adapters.length" class="text-xs text-neutral-500">
                  未检测到可用网卡
                </span>
              </div>
            </n-checkbox-group>
          </div>
        </template>
      </setting-item>

      <setting-item title="局域网访问地址" description="设备访问以下地址即可调用网易云接口">
        <template #action>
          <div class="flex flex-col gap-1 text-xs leading-5">
            <span v-if="!lanApi.lanAddresses.length" class="text-neutral-500">
              未检测到可用地址
            </span>
            <span
              v-for="addr in lanApi.lanAddresses"
              :key="addr"
              class="text-neutral-500 break-all"
            >
              {{ addr }}
            </span>
          </div>
        </template>
      </setting-item>
    </template>

    <setting-item
      :title="t('settings.application.remoteControl')"
      :description="t('settings.application.remoteControlDesc')"
    >
      <s-btn @click="showRemoteControlModal = true">{{ t('common.configure') }}</s-btn>
    </setting-item>

    <proxy-settings
      v-model:show="showProxyModal"
      :config="proxyForm"
      @confirm="handleProxyConfirm"
    />

    <remote-control-setting v-model:visible="showRemoteControlModal" />
  </setting-section>
</template>

<script setup lang="ts">
import { inject, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import ProxySettings from '@/components/settings/ProxySettings.vue';
import RemoteControlSetting from '@/components/settings/ServerSetting.vue';
import { isElectron } from '@/utils';

import { SETTINGS_DATA_KEY, SETTINGS_MESSAGE_KEY } from '../keys';
import SBtn from '../SBtn.vue';
import SettingItem from '../SettingItem.vue';
import SettingSection from '../SettingSection.vue';
import SInput from '../SInput.vue';

const { t } = useI18n();
const setData = inject(SETTINGS_DATA_KEY)!;
const message = inject(SETTINGS_MESSAGE_KEY)!;

const showProxyModal = ref(false);
const proxyForm = ref({ protocol: 'http', host: '127.0.0.1', port: 7890 });

// 局域网 API 开关与网卡选择（仅 Electron；主进程 music-api:get-info / set-lan）
interface MusicApiInfo {
  lanApiEnabled: boolean;
  port: number;
  lanAddresses: string[];
  adapters: { name: string; address: string; family: 'IPv4' | 'IPv6' }[];
  selectedAdapters: string[];
}
const lanApi = ref<MusicApiInfo>({
  lanApiEnabled: false,
  port: 0,
  lanAddresses: [],
  adapters: [],
  selectedAdapters: []
});
const lanApiLoading = ref(false);
const showRemoteControlModal = ref(false);

const refreshLanApi = () => {
  if (!isElectron || !window.electron?.ipcRenderer) return;
  window.electron.ipcRenderer
    .invoke('music-api:get-info')
    .then((info: MusicApiInfo) => {
      lanApi.value = info;
    })
    .catch(() => {
      // 主进程未就绪时忽略，开关仍可切换
    });
};

const applyLanApi = async (payload: { enabled: boolean; adapters?: string[] }) => {
  lanApiLoading.value = true;
  try {
    lanApi.value = await window.electron.ipcRenderer.invoke('music-api:set-lan', payload);
    message.success(
      payload.enabled
        ? payload.adapters && payload.adapters.length
          ? '局域网 API 已更新监听网卡'
          : '局域网 API 已开启（全部网卡，含 IPv6）'
        : '已恢复仅本机访问'
    );
  } catch (error) {
    console.error('切换局域网 API 失败:', error);
    message.error('切换失败，请重启应用后重试');
  } finally {
    lanApiLoading.value = false;
  }
};

const toggleLanApi = (val: boolean) => {
  applyLanApi({ enabled: val, adapters: lanApi.value.selectedAdapters });
};

const saveAdapters = (selected: Array<string | number>) => {
  applyLanApi({ enabled: true, adapters: selected.map(String) });
};

onMounted(refreshLanApi);

watch(
  () => setData.value.proxyConfig,
  (newVal) => {
    if (newVal) {
      proxyForm.value = {
        protocol: newVal.protocol || 'http',
        host: newVal.host || '127.0.0.1',
        port: newVal.port || 7890
      };
    }
  },
  { immediate: true, deep: true }
);

const handleProxyConfirm = async (proxyConfig: any) => {
  setData.value = {
    ...setData.value,
    proxyConfig: { enable: setData.value.proxyConfig?.enable || false, ...proxyConfig }
  };
  message.success(t('settings.network.messages.proxySuccess'));
};

const validateAndSaveRealIP = () => {
  const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
  if (!setData.value.realIP || ipRegex.test(setData.value.realIP)) {
    setData.value = { ...setData.value, realIP: setData.value.realIP, enableRealIP: true };
    if (setData.value.realIP) {
      message.success(t('settings.network.messages.realIPSuccess'));
    }
  } else {
    message.error(t('settings.network.messages.realIPError'));
    setData.value = { ...setData.value, realIP: '' };
  }
};

watch(
  () => setData.value.enableRealIP,
  (newVal) => {
    if (!newVal) {
      setData.value = { ...setData.value, realIP: '', enableRealIP: false };
    }
  }
);
</script>
