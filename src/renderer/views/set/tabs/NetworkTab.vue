<template>
  <setting-section v-if="isElectron" :title="t('settings.sections.network')">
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
      description="勾选网卡即启用：本机始终可用，同一局域网内的设备访问所选地址即可调用接口；全部不勾选 = 不启用，仅本机可用。网卡 / IP / 端口在「配置」里调整"
    >
      <template #action>
        <div class="flex items-center gap-2">
          <n-switch
            :value="lanApi.lanApiEnabled"
            :disabled="lanApiLoading"
            @update:value="toggleLanApi"
          >
            <template #checked>开</template>
            <template #unchecked>关</template>
          </n-switch>
          <s-btn @click="showLanApiModal = true">配置</s-btn>
        </div>
      </template>
    </setting-item>

    <n-modal
      v-model:show="showLanApiModal"
      preset="card"
      title="局域网 API 配置"
      class="w-[560px] max-md:w-[92vw]"
    >
      <div class="flex flex-col gap-4">
        <!-- 端口 -->
        <div>
          <p class="text-sm font-medium mb-2">音乐 API 端口（1024 ~ 65535）</p>
          <n-input-number
            v-model:value="draftPort"
            :min="1024"
            :max="65535"
            :show-button="false"
            class="w-40"
            placeholder="30488"
            :disabled="lanApiLoading"
          />
        </div>

        <!-- 网卡选择 -->
        <div>
          <p class="text-sm font-medium mb-2">
            监听网卡（勾选 = 启用并只监听所选网卡；全部不勾选 = 不启用，仅本机可用）
          </p>
          <n-checkbox-group v-model:value="draftAdapters" :disabled="lanApiLoading">
            <div
              class="flex flex-col gap-2 overflow-y-auto"
              :class="adaptersExpanded ? 'max-h-[360px]' : 'max-h-[90px]'"
            >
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
            <s-btn
              v-if="lanApi.adapters.length > 3"
              variant="ghost"
              class="!px-2 !py-0.5 !text-xs mt-1"
              @click="adaptersExpanded = !adaptersExpanded"
            >
              {{ adaptersExpanded ? '收起' : `更多（共 ${lanApi.adapters.length} 个网卡）` }}
            </s-btn>
          </n-checkbox-group>
        </div>

        <!-- 当前监听地址（实时状态，主进程读取） -->
        <div>
          <p class="text-sm font-medium mb-2">当前监听地址（设备访问这些地址即可调用接口）</p>
          <div
            class="flex flex-col gap-1 text-xs leading-5 overflow-y-auto"
            :class="addressesExpanded ? 'max-h-[240px]' : 'max-h-[64px]'"
          >
            <span v-if="!lanApi.lanAddresses.length" class="text-neutral-500">
              未检测到可用地址
            </span>
            <span v-for="addr in lanApi.lanAddresses" :key="addr" class="text-neutral-500 break-all">
              {{ addr }}
            </span>
          </div>
          <s-btn
            v-if="lanApi.lanAddresses.length > 3"
            variant="ghost"
            class="!px-2 !py-0.5 !text-xs mt-1"
            @click="addressesExpanded = !addressesExpanded"
          >
            {{ addressesExpanded ? '收起' : `更多（共 ${lanApi.lanAddresses.length} 个地址）` }}
          </s-btn>
          <p class="text-[11px] text-neutral-400 mt-1">
            以上为当前实际生效状态；修改端口 / 网卡后需点击「保存」应用
          </p>
        </div>

        <p class="text-xs text-neutral-400 leading-5">
          安全提示：API 带网易云登录态，开启局域网等于共享账号接口给同一网络内的设备。只建议在可信网络开启，切勿暴露到公网。
        </p>

        <!-- 保存 / 取消 -->
        <div class="flex items-center justify-end gap-2">
          <s-btn :disabled="lanApiLoading" @click="showLanApiModal = false">取消</s-btn>
          <s-btn variant="primary" :loading="lanApiLoading" @click="saveLanApiConfig">
            保存
          </s-btn>
        </div>
      </div>
    </n-modal>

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
  /** 主进程返回的真实错误（切换失败原因），无错误时不存在 */
  error?: string;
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

const refreshLanApi = (): Promise<void> => {
  if (!isElectron || !window.electron?.ipcRenderer) return Promise.resolve();
  return window.electron.ipcRenderer
    .invoke('music-api:get-info')
    .then((info: MusicApiInfo) => {
      lanApi.value = info;
    })
    .catch(() => {
      // 主进程未就绪时忽略，开关仍可切换
    });
};

const applyLanApi = async (payload: { enabled: boolean; adapters?: string[]; port?: number }) => {
  lanApiLoading.value = true;
  try {
    const result = await window.electron.ipcRenderer.invoke('music-api:set-lan', payload);
    lanApi.value = result;
    if (result?.error) {
      // 主进程重启失败：返回了真实错误（如端口冲突），监听状态保持原样
      message.error(`切换失败：${result.error}（原监听已停止，请重试或重启应用）`);
    } else {
      message.success(
        payload.enabled ? '局域网 API 已启用，设备访问监听地址即可调用' : '已恢复仅本机访问'
      );
    }
  } catch (error) {
    console.error('切换局域网 API 失败:', error);
    message.error('切换失败，请重启应用后重试');
  } finally {
    lanApiLoading.value = false;
  }
};

const toggleLanApi = (val: boolean) => {
  if (val && !lanApi.value.selectedAdapters.length) {
    message.warning('请先在「配置」中勾选要监听的网卡，保存后即启用');
    return;
  }
  applyLanApi({ enabled: val, adapters: lanApi.value.selectedAdapters });
};

/** 配置弹窗：编辑草稿，点「保存」才应用到主进程；状态一律以 music-api:get-info 返回为准 */
const showLanApiModal = ref(false);
const draftPort = ref<number | null>(null);
const draftAdapters = ref<string[]>([]);
// 网卡 / 监听地址列表折叠状态（超过 3 个折叠，右侧滚动条）
const adaptersExpanded = ref(false);
const addressesExpanded = ref(false);

watch(showLanApiModal, (v) => {
  if (v) {
    adaptersExpanded.value = false;
    addressesExpanded.value = false;
    // 打开时重新读取主进程实际状态，再用当前值初始化草稿
    void refreshLanApi().then(() => {
      draftPort.value = lanApi.value.port || 30488;
      draftAdapters.value = [...lanApi.value.selectedAdapters];
    });
  }
});

const saveLanApiConfig = async (): Promise<void> => {
  const port = Number(draftPort.value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    message.error('端口需为 1024 ~ 65535 的整数');
    return;
  }
  // 勾选网卡 = 启用；全部取消勾选 = 不启用（仅本机）
  const enabled = draftAdapters.value.length > 0;
  await applyLanApi({ enabled, adapters: [...draftAdapters.value], port });
  // 应用后回读确认状态（applyLanApi 已把 get-info 结果写入 lanApi）
  if (!lanApi.value.error) {
    showLanApiModal.value = false;
  }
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
