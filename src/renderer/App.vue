<template>
  <div class="app-container h-full w-full" :class="{ mobile: isMobile, noElectron: !isElectron }">
    <n-config-provider :theme="theme === 'dark' ? darkTheme : lightTheme">
      <n-dialog-provider>
        <n-message-provider>
          <router-view></router-view>
          <disclaimer-modal></disclaimer-modal>
        </n-message-provider>
      </n-dialog-provider>
    </n-config-provider>
  </div>
</template>

<script setup lang="ts">
import { cloneDeep } from 'lodash';
import { createDiscreteApi, darkTheme, lightTheme } from 'naive-ui';
import { computed, nextTick, onMounted, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import DisclaimerModal from '@/components/common/DisclaimerModal.vue';
import { LANGUAGE_DISPLAY_NAMES } from '@i18n/languages';
import { usePlayerStore } from '@/store/modules/player';
import type { SongResult } from '@/types/music';
import { usePlayerCoreStore } from '@/store/modules/playerCore';
import { useSettingsStore } from '@/store/modules/settings';
import { useUserStore } from '@/store/modules/user';
import { consumeBack } from '@/utils/backHandler';
import { isElectron, isLyricWindow } from '@/utils';
import { checkLoginStatus } from '@/utils/auth';

import { initAudioListeners, initMusicHook } from './hooks/MusicHook';
import { audioService } from './services/audioService';
import { isMobile } from './utils';
import { useAppShortcuts } from './utils/appShortcuts';

const { locale } = useI18n();
const settingsStore = useSettingsStore();
const playerStore = usePlayerStore();
const playerCoreStore = usePlayerCoreStore();
const userStore = useUserStore();
const router = useRouter();

// 监听语言变化
watch(
  () => settingsStore.setData.language,
  (newLanguage) => {
    // 只接受仍受支持的语言(旧配置里可能存了已精简掉的语言, 回退默认)
    if (newLanguage && newLanguage !== locale.value && LANGUAGE_DISPLAY_NAMES[newLanguage]) {
      locale.value = newLanguage;
    }
  },
  { immediate: true }
);

const theme = computed(() => {
  return settingsStore.theme;
});

// 监听字体变化并应用
watch(
  () => [settingsStore.setData.fontFamily, settingsStore.setData.fontScope],
  ([newFont, fontScope]) => {
    const appElement = document.body;
    if (newFont && fontScope === 'global') {
      appElement.style.fontFamily = newFont;
    } else {
      appElement.style.fontFamily = '';
    }
  }
);

const handleSetLanguage = (value: string) => {
  console.log('应用语言变更:', value);
  if (value) {
    locale.value = value;
  }
};

if (!isLyricWindow.value) {
  settingsStore.initializeSettings();
  settingsStore.initializeTheme();
  settingsStore.initializeSystemFonts();

  // 初始化登录状态 - 从 localStorage 恢复用户信息和登录类型
  const loginInfo = checkLoginStatus();
  if (loginInfo.isLoggedIn) {
    if (loginInfo.user && !userStore.user) {
      userStore.setUser(loginInfo.user);
    }
    if (loginInfo.loginType && !userStore.loginType) {
      userStore.setLoginType(loginInfo.loginType);
    }
  }
}

handleSetLanguage(settingsStore.setData.language);

// 监听迷你模式状态
if (isElectron) {
  window.api.onLanguageChanged(handleSetLanguage);
  window.electron.ipcRenderer.on('mini-mode', (_, value) => {
    settingsStore.setMiniMode(value);
    // 切换迷你/主界面时复位全屏播放页状态：
    // musicFull 残留为 true 会让返回主界面后第一次点击歌曲信息被"取反"关闭，
    // 表现为全屏页打不开（#242）
    playerStore.setMusicFull(false);
    if (value) {
      // 存储当前路由
      localStorage.setItem('currentRoute', router.currentRoute.value.path);
      router.push('/mini');
    } else {
      // 清理迷你模式下设置的 body 样式
      document.body.style.height = '';
      document.body.style.overflow = '';
      // 恢复当前路由
      const currentRoute = localStorage.getItem('currentRoute');
      if (currentRoute) {
        router.push(currentRoute);
        localStorage.removeItem('currentRoute');
      } else {
        router.push('/');
      }
    }
  });
}

// 使用应用内快捷键
useAppShortcuts();

onMounted(async () => {
  playerStore.setIsPlay(false);
  if (isLyricWindow.value) {
    return;
  }

  // 检查网络状态，离线时自动跳转到本地音乐页面
  if (!navigator.onLine) {
    router.push('/local-music');
  }

  // 监听网络状态变化，断网时跳转到本地音乐页面
  const handleOffline = () => {
    router.push('/local-music');
  };
  window.addEventListener('offline', handleOffline);
  onUnmounted(() => {
    window.removeEventListener('offline', handleOffline);
  });

  // 初始化 MusicHook，注入 playerStore
  initMusicHook(playerStore);

  // 安卓物理返回键（所有 Capacitor 环境，含平板模式）：
  // 有弹层先派发 Escape 尝试关闭；首页连按两次退出（2 秒内），其他页面返回上级（来源页）
  if ((window as any).Capacitor?.isNativePlatform?.()) {
    import('@capacitor/app').then(({ App: CapApp }) => {
      let lastBackPress = 0;
      const { message: backMessage } = createDiscreteApi(['message']);
      CapApp.addListener('backButton', () => {
        // 1) 自绘面板关闭回调栈（全屏歌词页/播放设置等组件注册的关闭逻辑）
        if (consumeBack()) return;
        // 2) 全屏播放页：返回退出全屏
        if (playerStore.musicFull) {
          playerStore.setMusicFull(false);
          return;
        }
        // 3) 自绘播放列表抽屉（非 naive-ui 弹层，下面的 overlay 检测不到）：优先关闭/隐藏
        if (playerStore.playListDrawerVisible) {
          playerStore.setPlayListDrawerVisible(false);
          return;
        }
        // 4) 有弹层先派发 Escape 尝试关闭（naive-ui 弹层默认响应 esc）
        const overlay = document.querySelector('.n-modal, .n-drawer, .n-popover');
        if (overlay) {
          document.body.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
          );
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return;
        }
        // 首页：不回退历史，连按两次退出应用
        if (router.currentRoute.value.path === '/') {
          const now = Date.now();
          if (now - lastBackPress < 2000) {
            CapApp.exitApp();
          } else {
            lastBackPress = now;
            backMessage.info('再按一次返回键退出');
          }
          return;
        }
        // 其他页面：返回上级；无上级历史时回首页
        if (window.history.state?.back) {
          router.back();
        } else {
          router.push('/');
        }
      });
    });
  }

  // 设置 URL 过期自动续播处理器
  const { setupUrlExpiredHandler } = await import('@/services/playbackController');
  setupUrlExpiredHandler();
  // 初始化播放状态
  await playerStore.initializePlayState();

  // 初始化音频设备变化监听器
  playerCoreStore.initAudioDeviceListener();

  // 音源体系统一迁移（幂等：LX 脚本入库、旧 key remap、初始化用户排序）
  // 插件沙箱按需懒加载，无需启动预热。
  // 延迟到空闲时段执行：与首帧渲染无依赖关系，不占启动关键路径（安卓冷启动白屏优化）
  const migrateSources = async () => {
    try {
      const { migrateLegacyMusicSources } = await import('@/services/musicSource/migration');
      migrateLegacyMusicSources();
      // 预置音源播种必须在迁移之后执行（迁移会重写 enabledMusicSources，
      // 先播种会被覆盖；v3 播种同时负责把预置插件与内置源写进启用集合）
      const { seedPresetMusicSources } = await import('@/services/musicSource/seedPresets');
      seedPresetMusicSources().catch((error: unknown) => {
        console.warn('[预设音源] 播种异常:', error);
      });
    } catch (error) {
      console.error('[App] 音源迁移失败:', error);
    }
  };
  (window as any).requestIdleCallback?.(migrateSources) ?? setTimeout(migrateSources, 200);

  // 如果有正在播放的音乐，则初始化音频监听器
  if (playerStore.playMusic && playerStore.playMusic.id) {
    // 使用 nextTick 确保 DOM 更新后再初始化
    await nextTick();
    initAudioListeners();
    if (isElectron) {
      window.api.sendSong(cloneDeep(playerStore.playMusic));
    }
  }

  audioService.releaseOperationLock();

  // 手机遥控器被控端：把播放状态持续上报给主进程的 HTTP 服务
  if (isElectron) {
    const { initRemoteControlBridge } = await import('@/utils/remoteControlBridge');
    initRemoteControlBridge();
  }

  // WebDAV 同步：桌面 / 安卓 / 网页三端都要（安卓走 CapacitorHttp，不依赖主进程）
  const { initWebdavAutoSync } = await import('@/services/webdavSync');
  initWebdavAutoSync();

  // 启动时先用缓存立即出内容；只有缓存为空（首次使用）才后台自动扫描，
  // 已有音乐信息时不自动重扫（用户要求：不要每次都扫描，需要时手动点刷新）
  if (isElectron) {
    const { useLocalMusicStore } = await import('@/store/modules/localMusic');
    const localMusicStore = useLocalMusicStore();
    await localMusicStore.loadFromCache();
    if (!localMusicStore.musicList.length) {
      localMusicStore.scanFolders().catch((error) => {
        console.error('[App] 启动时自动扫描本地音乐失败:', error);
      });
    }

    // ── 文件关联：「用 AlgerMusicPlayer 播放」音频文件 ──
    // 注册表关联后，双击/右键打开音频文件会带路径启动应用（首启动或第二实例）
    // opts.mini=true：冷启动场景——以迷你播放器状态打开（不跳主界面）
    const openAudioFiles = async (
      paths: string[],
      opts?: { mini?: boolean }
    ): Promise<void> => {
      if (!paths?.length) return;
      const { toSongResult } = await import('@/utils/localMusicUtils');
      const { useLocalMusicStore } = await import('@/store/modules/localMusic');
      const localMusicStore = useLocalMusicStore();
      const metas: Record<string, any>[] = [];
      for (const p of paths) {
        try {
          const meta = await window.electron.ipcRenderer.invoke('scan-single-audio-file', p);
          if (!meta || meta.error || !meta.filePath) continue;
          metas.push(meta);
        } catch {
          continue; // 单个文件解析失败不影响其余
        }
      }
      if (!metas.length) return;
      // 入库（pinned 不被扫描清理）+ 加入「默认分组」
      let entries: any[] = [];
      try {
        entries = await localMusicStore.addExternalEntries(metas);
      } catch (error) {
        console.error('[App] 文件关联歌曲入库失败:', error);
        // 入库失败不影响播放，用元数据临时构造
        entries = metas.map((m) => ({ ...m, id: m.filePath }));
      }
      const songs: SongResult[] = entries.map((entry) => toSongResult(entry as any));
      if (!songs.length) return;
      try {
        await playerStore.setPlay(songs[0]);
        playerStore.setPlayMusic(true);
        playerStore.setIsPlay(true);
        // 全部歌曲加入播放列表（第一首由 setPlay 处理，这里补去重兜底）
        for (const s of songs) {
          if (!playerStore.playList.some((x) => String(x.id) === String(s.id))) {
            playerStore.playList.push(s);
          }
        }
        if (opts?.mini) {
          // 冷启动关联打开：直接进入迷你播放器状态（主进程缩窗 + navigate('/mini')）
          setTimeout(() => {
            window.api.miniWindow();
          }, 600); // 等窗口完成初始化，避免启动瞬间闪大窗
        } else {
          // 应用已运行：跳转本地音乐页，方便用户看到刚打开的歌曲
          router.push('/local-music');
        }
      } catch (error) {
        console.error('[App] 文件关联打开播放失败:', error);
      }
    };
    window.electron.ipcRenderer.on('open-audio-file', (_event, files: string[]) => {
      openAudioFiles(files);
    });
    // 冷启动：本次启动 argv 携带的音频文件 → 迷你播放器状态打开
    try {
      const pending = await window.electron.ipcRenderer.invoke('take-open-file-args');
      if (pending?.length) {
        openAudioFiles(pending, { mini: true });
      } else if (window.api.getStartMode) {
        // 开机自启 --mini：不带音频文件也直接进迷你播放器
        const startMode = await window.api.getStartMode();
        if (startMode === 'mini') {
          setTimeout(() => {
            window.api.miniWindow();
          }, 600); // 等窗口完成初始化，避免启动瞬间闪大窗
        }
      }
    } catch {
      /* 主进程未注册时忽略 */
    }
  }
});
</script>

<style lang="scss" scoped>
.app-container {
  user-select: none;
}

.mobile {
  .text-base {
    font-size: 14px !important;
  }
}

.html:has(.mobile) {
  font-size: 14px;
}
</style>
