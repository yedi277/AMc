/**
 * 预置洛雪（LX Music）音源
 *
 * 首次启动时自动播种进插件库（见 services/musicSource/seedPresets.ts），
 * 后续更新由插件库的 sourceUrl 更新检查接管。
 *
 * - local：打包在 APK/Web 产物内（publicDir resources/lx-sources/），离线可用
 */
export type PresetMusicSource = {
  name: string;
  url: string;
  kind: 'online' | 'local';
};

export const PRESET_MUSIC_SOURCES: PresetMusicSource[] = [
  { name: 'hello world 260925', url: 'lx-sources/hello-world-260925.js', kind: 'local' },
  { name: '全豆要[聚合音源] v9.3', url: 'lx-sources/quandouyao-juhe-v9.3.js', kind: 'local' },
  { name: '星海音乐源 v3.2.15', url: 'lx-sources/xinghai-v3.2.15.js', kind: 'local' },
  { name: '玉宁熙-Pro v1.2.2', url: 'lx-sources/yuningxi-pro-v1.2.2.js', kind: 'local' },
  { name: '大鱼吃小鱼 v1.9.0', url: 'lx-sources/dayu-v1.9.0.js', kind: 'local' },
  { name: '惜缘惜梦 v3.0.1', url: 'lx-sources/xiyuanximeng-v3.0.1.js', kind: 'local' },
  { name: '杰翔聚合音源 v2.3.0', url: 'lx-sources/jiexiang-juhe-v2.3.0.js', kind: 'local' }
];

/**
 * 已从预置清单移除的旧音源 URL —— 播种时自动卸载
 */
export const RETIRED_PRESET_URLS = [
  // 最早一批在线源
  'https://api.v2.sukimon.me:19742/script?key=LXMusic_dmsowplaeq',
  'https://raw.githubusercontent.com/pdone/lx-music-source/main/huibq/latest.js',
  'https://raw.niuma666bet.buzz/Huibq/keep-alive/master/render_api.js',
  'https://raw.githubusercontent.com/pdone/lx-music-source/main/flower/latest.js',
  'https://tt.tenmeng.com/moonue/js/yecao202412.js',
  // v4 清理：SixYin 在线源 + 上一批本地源
  'https://raw.githubusercontent.com/pdone/lx-music-source/main/sixyin/latest.js',
  '/lx-sources/hywmusic-beta-v0.74.0.js',
  '/lx-sources/hywmusic-v1.2.0.js',
  '/lx-sources/kxh-test-v1.7.17.js',
  '/lx-sources/dujia-luoxue-v7.js',
  '/lx-sources/juhe-api-v3.js',
  '/lx-sources/changqing-svip-v1.2.0.js',
  '/lx-sources/molan-juhe-v2.3.4.js'
];
