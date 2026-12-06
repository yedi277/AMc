/**
 * 预置音源播种：启动时把 PRESET_MUSIC_SOURCES 安装进插件库。
 *
 * - 按 sourceUrl 判断是否已安装，重复启动不重复装；
 * - online 源从网络拉取，local 源从应用内 /lx-sources/ 读取（离线可用）；
 * - 单个源失败（网络/探测失败）静默跳过，不影响启动与其它源；
 * - RETIRED_PRESET_URLS 中已淘汰的预置源自动卸载；
 * - 播种标记带版本号：预置清单变更（v3 > v2 > v1）会自动补装/清理；
 * - v3：安装后自动把插件 key 写入 enabledMusicSources / musicSourceOrder，
 *   并确保 customApi/netease/gdmusic 内置源处于启用集合
 *   （统一迁移只 remap 旧配置，不会启用新装插件——否则新装 APK 全部音源
 *   都不在启用集合，resolveSong 链为空，表现为「当前歌曲播放失败」）。
 */
import { PRESET_MUSIC_SOURCES, RETIRED_PRESET_URLS } from '@/const/presetMusicSources';
import { useSettingsStore } from '@/store';

import { MusicSourcePluginStore } from './pluginStore';

const SEED_MARKER_VERSION = 'v6';
const seededKey = `preset_music_sources_seeded_${SEED_MARKER_VERSION}`;

/** 归一化 URL 用于比较：去掉开头斜杠（兼容 v4 时代的绝对路径安装记录） */
const normUrl = (url: string): string => url.replace(/^\/+/, '');

/** 无论何种安装路径都必须启用的内置源 */
const REQUIRED_BUILTIN_SOURCES = ['netease', 'gdmusic', 'customApi'] as const;

/** 解析预置源 URL：相对路径以当前页面(含子目录部署)为基准 */
const resolvePresetUrl = (url: string): string => {
  try {
    return new URL(url, document.baseURI).toString();
  } catch {
    return url;
  }
};

/** 把插件 key 与内置源写进启用集合和排序（幂等） */
const ensureEnabled = (pluginKeys: string[]): void => {
  const settingsStore = useSettingsStore();
  const data = settingsStore.setData;
  const enabled = new Set<string>([
    ...(data.enabledMusicSources || []),
    ...REQUIRED_BUILTIN_SOURCES,
    ...pluginKeys
  ]);
  // 顺序：插件在前（APK 匿名状态下官方源必被风控，放前面只会白等 1~3 秒）
  const oldOrder = (data.musicSourceOrder || []).filter((k) => k !== 'netease');
  const order = new Set<string>(['customApi', ...pluginKeys, 'gdmusic', ...oldOrder, 'netease']);
  settingsStore.setSetData({
    enabledMusicSources: [...enabled],
    musicSourceOrder: [...order]
  });
};

export const seedPresetMusicSources = async (): Promise<void> => {
  if (localStorage.getItem(seededKey)) return;

  const results: string[] = [];

  // 1) 卸载已淘汰的旧预置源
  const installed = MusicSourcePluginStore.getPlugins();
  for (const retired of RETIRED_PRESET_URLS) {
    const victim = installed.find((p) => normUrl(p.sourceUrl) === normUrl(retired));
    if (victim) {
      MusicSourcePluginStore.removePlugin(victim.id);
      results.push(`卸载已淘汰源: ${victim.name}`);
    }
  }

  // 2) 补装/保留预置源
  const current = MusicSourcePluginStore.getPlugins();
  for (const preset of PRESET_MUSIC_SOURCES) {
    if (current.some((p) => normUrl(p.sourceUrl) === normUrl(preset.url))) {
      results.push(`${preset.name}: 已存在`);
      continue;
    }
    try {
      // 双路径回退 + 内容校验：
      // - 根目录 lx-sources/（APK/线上）优先，404 或返回 HTML(SPA 回退服务器) 时改试 assets/lx-sources/
      //   （PHP 本地版等把音源收进 assets 的部署结构）
      // - 必须校验内容非 HTML：php -S / Capacitor 等对不存在路径可能回退 index.html(200)
      let content: string | null = null;
      for (const candidate of [preset.url, `assets/${preset.url}`]) {
        try {
          const res = await fetch(resolvePresetUrl(candidate), { redirect: 'follow' });
          if (!res.ok) continue;
          const text = await res.text();
          if (text && text.length > 32 && !text.trimStart().startsWith('<')) {
            content = text;
            break;
          }
        } catch {
          // 网络/解析失败，试下一个候选路径
        }
      }
      if (!content) {
        results.push(`${preset.name}: 未找到脚本跳过`);
        continue;
      }
      if (content.length < 32) {
        results.push(`${preset.name}: 空脚本跳过`);
        continue;
      }
      await MusicSourcePluginStore.installFromSource(content, {
        name: preset.name,
        sourceUrl: preset.url
      });
      results.push(`${preset.name}: 已安装`);
    } catch (error) {
      results.push(
        `${preset.name}: 失败 ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // 3) 启用：全部预置插件 + 内置源（v3 核心修复）
  const final = MusicSourcePluginStore.getPlugins();
  const presetKeys = final
    .filter((p) => PRESET_MUSIC_SOURCES.some((preset) => normUrl(preset.url) === normUrl(p.sourceUrl)))
    .map((p) => `plugin:${p.id}`);
  ensureEnabled(presetKeys);
  results.push(`已启用 ${presetKeys.length} 个预置插件 + 内置源`);

  console.info(`[预设音源] 播种结果(${SEED_MARKER_VERSION}):\n  ` + results.join('\n  '));
  // 有失败/跳过的源不写标记：下次启动自动重试（旧逻辑失败也写标记，导致音源链为空且永不修复）
  const hasFailure = results.some((r) => r.includes('失败') || r.includes('跳过'));
  if (!hasFailure) {
    localStorage.setItem(seededKey, '1');
  }
};
