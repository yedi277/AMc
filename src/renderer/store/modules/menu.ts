import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

import homeRouter from '@/router/home';
import { isCapacitorNative } from '@/services/offlineDownload';
import { useSettingsStore } from '@/store/modules/settings';
import { isElectron } from '@/utils';

/**
 * App 手机模式（普通模式）默认导航：只保留 5 项，按此顺序展示。
 * 平板模式/桌面 Electron / 网页端维持完整导航不变。
 */
export const APP_NAV_PATHS = ['/', '/toplist', '/local-music', '/history', '/user'];

export const useMenuStore = defineStore('menu', () => {
  const allMenus = ref(homeRouter);
  const settingsStore = useSettingsStore();

  const menus = computed(() => {
    // App 手机模式（普通模式）：白名单 + 固定顺序（忽略 hideInSidebar 等标记）
    // 平板模式保留完整导航，只有普通模式才简化
    if (isCapacitorNative && settingsStore.isMobile) {
      return APP_NAV_PATHS.map(
        (path) => allMenus.value.find((item: any) => item.path === path)
      ).filter(Boolean);
    }
    return allMenus.value.filter((item) => {
      if (item.meta?.electronOnly && !isElectron && !isCapacitorNative) {
        return false;
      }
      if (item.meta?.hideInSidebar) {
        // 手机端底部菜单显示全部 isMobile 路由（否则本地音乐等页面找不到入口，
        // 只有平板模式的 PC 布局侧边栏/标签页能看到）；桌面侧边栏维持隐藏标记不变
        if (!settingsStore.isMobile) {
          return false;
        }
      }
      if (settingsStore.isMobile) {
        return item.meta?.isMobile !== false;
      }
      return true;
    });
  });

  const setMenus = (newMenus: any[]) => {
    allMenus.value = newMenus;
  };

  return {
    menus,
    setMenus
  };
});
