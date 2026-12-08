/**
 * 随机推荐离线缓存服务（Capacitor / App 环境）
 *
 * 流程：选风格（歌单分类）→ 随机挑一个该风格歌单 → 随机挑 N 首
 * → 逐首解析直链并缓存到 Download/Music/cache。
 * 缓存歌曲在「本地音乐」页可见（选 Download/Music 文件夹即可扫到 cache 子目录）。
 */
import { getListByCat, getListDetail } from '@/api/list';
import { getPlaylistCategory, getRecommendMusic } from '@/api/home';

/** 风格候选兜底（catlist 接口失败时使用） */
export const RECOMMEND_STYLE_FALLBACK = [
  '华语',
  '流行',
  '摇滚',
  '民谣',
  '电子',
  '说唱',
  '古风',
  '爵士',
  '轻音乐',
  '金属'
];

/** 拉取风格选项：歌单分类接口 → 失败用兜底列表 */
export async function fetchStyleOptions(): Promise<string[]> {
  try {
    const { data } = await getPlaylistCategory();
    const names = (data?.sub || [])
      .map((s: { name: string }) => s.name)
      .filter((n: string) => !!n);
    if (names.length > 0) return names as string[];
  } catch (error) {
    console.warn('[推荐缓存] 拉取分类失败，使用兜底风格:', error);
  }
  return RECOMMEND_STYLE_FALLBACK;
}

interface PlaylistsResponse {
  playlists: Array<{ id: number; name: string; trackCount?: number }>;
  total?: number;
  more?: boolean;
}

/** 数组随机取 n 个（不重复） */
function pickRandom<T>(arr: T[], n: number): T[] {
  const pool = [...arr];
  const out: T[] = [];
  while (out.length < n && pool.length > 0) {
    out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return out;
}

/**
 * 随机取某风格下的歌曲。
 * 随机翻页挑歌单 → 歌单详情取曲目 → 随机挑 count 首。
 */
export async function fetchRandomSongsByStyle(
  style: string,
  count: number
): Promise<any[]> {
  // 随机页偏移：total 未知时按 200 首歌单规模估算，页大小 50
  let offset = 0;
  try {
    const probe = await getListByCat({ cat: style, offset: 0, limit: 1 });
    const total = (probe.data as unknown as PlaylistsResponse)?.total ?? 0;
    const maxPage = Math.max(0, Math.floor(Math.min(total, 400) / 50) - 1);
    offset = Math.floor(Math.random() * (maxPage + 1)) * 50;
  } catch {
    offset = 0;
  }

  const { data } = await getListByCat({ cat: style, offset, limit: 50 });
  const playlists = (data as unknown as PlaylistsResponse)?.playlists || [];
  if (playlists.length === 0) throw new Error('该风格下没有可用歌单');

  // 按歌单曲目数加权随机挑（歌越多越可能被选中），最多试 3 个歌单凑够数量
  const songs: any[] = [];
  const usedIds = new Set<number>();
  let candidates = pickRandom(playlists, Math.min(3, playlists.length));
  for (const pl of candidates) {
    if (songs.length >= count) break;
    try {
      const detail = await getListDetail(pl.id);
      const tracks: any[] = detail.data?.playlist?.tracks || [];
      const fresh = tracks.filter((t) => !usedIds.has(t.id));
      const need = count - songs.length;
      const picked = pickRandom(fresh, need);
      picked.forEach((t) => usedIds.add(t.id));
      songs.push(...picked);
    } catch (error) {
      console.warn('[推荐缓存] 歌单详情拉取失败，跳过:', pl.id, error);
    }
  }
  return songs.slice(0, count);
}

/**
 * 风格未选时的兜底：从「推荐音乐」（个人推荐新歌 /personalized/newsong）里随机挑。
 * 返回 SongResult[]，与 fetchRandomSongsByStyle 的消费方兼容（name / ar）。
 */
export async function fetchRandomSongsFromRecommend(count: number): Promise<any[]> {
  const { data } = await getRecommendMusic({ limit: 100 });
  const songs: any[] = ((data as unknown as { result?: any[] })?.result || []) as any[];
  if (songs.length === 0) throw new Error('推荐音乐拉取失败');
  return pickRandom(songs, count);
}
