/**
 * 远程遥控桥接（电脑端起服务端角色）
 *
 * - 每秒把播放状态推给主进程，供手机端 /api/status 拉取
 * - 队列单独一条通道，只在播放列表真的变化时更新，避免每秒搬运上千首歌
 * - 接收主进程转发来的遥控指令并落到播放器上
 *
 * 只在 Electron 下启用；Web / Android 端不需要（它们是被控端的客户端）。
 */
import { watch } from 'vue';

import { audioService } from '@/services/audioService';
import { usePlayerStore } from '@/store/modules/player';
import { isElectron } from '@/utils';

interface RemoteSong {
  id?: number | string;
  name?: string;
  picUrl?: string;
  artist?: string;
  album?: string;
  duration?: number;
}

let started = false;
let timer: ReturnType<typeof setInterval> | null = null;

/** 队列总量上限：再长手机端也没人翻，避免 IPC 搬运过大 */
const MAX_QUEUE_ITEMS = 500;

const toArtist = (song: any): string => {
  if (!song) return '';
  if (song.artistNames) return song.artistNames;
  const list = song.ar || song.artists || song.singers || [];
  if (Array.isArray(list) && list.length) {
    const joined = list
      .map((item: any) => item?.name)
      .filter(Boolean)
      .join(' / ');
    if (joined) return joined;
  }
  // 本地导入的歌曲没有歌手数组，歌手就是字符串
  if (typeof song.artist === 'string' && song.artist.trim()) return song.artist.trim();
  if (typeof song.singer === 'string' && song.singer.trim()) return song.singer.trim();
  return '';
};

const pickSong = (song: any): RemoteSong | null => {
  if (!song || !song.id) return null;
  return {
    id: song.id,
    name: song.name || '',
    picUrl: song.picUrl || song.al?.picUrl || '',
    artist: toArtist(song),
    album: song.al?.name || song.album || '',
    duration: Number(song.duration || song.dt || 0) || 0
  };
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** 推送一条轻量状态 + 必要时推送队列 */
const pushState = () => {
  const playerStore = usePlayerStore();
  const sound = audioService.getCurrentSound();
  const song = pickSong(playerStore.playMusic);

  const duration =
    Number(sound?.duration) > 0 ? Number(sound?.duration) : Number(song?.duration) || 0;
  const currentTime = Number(sound?.currentTime) || 0;
  const favoriteIds = (playerStore.favoriteList || []).map((id: any) => Number(id));

  window.api.sendRemoteState({
    song,
    isPlaying: Boolean(playerStore.play),
    currentTime: Number.isFinite(currentTime) ? currentTime : 0,
    duration: Number.isFinite(duration) ? duration : 0,
    volume: playerStore.getVolume(),
    isMuted: Boolean(playerStore.isMuted),
    isFavorite: song?.id ? favoriteIds.includes(Number(song.id)) : false,
    queueIndex: playerStore.playListIndex,
    playMode: Number(playerStore.playMode) || 0,
    updatedAt: Date.now()
  });

  pushQueue(playerStore);
};

let lastQueueKey = '';

/** 播放列表变化才重发队列 */
const pushQueue = (playerStore: ReturnType<typeof usePlayerStore>) => {
  const list = playerStore.playList || [];
  const key = `${list.length}:${list[0]?.id ?? ''}:${list[list.length - 1]?.id ?? ''}`;
  if (key === lastQueueKey) return;
  lastQueueKey = key;

  const queue = list
    .slice(0, MAX_QUEUE_ITEMS)
    .map((song: any) => pickSong(song))
    .filter(Boolean);

  window.api.sendRemoteQueue?.(queue);
};

/** 处理主进程转发来的遥控指令 */
const handleCommand = async (action: string, payload?: any) => {
  const playerStore = usePlayerStore();
  const num = (value: any, fallback = 0): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  try {
    switch (action) {
      case 'togglePlay': {
        if (playerStore.play) {
          await playerStore.handlePause();
        } else if (playerStore.playMusic?.id) {
          await playerStore.setPlay({ ...playerStore.playMusic });
        }
        break;
      }
      case 'play': {
        if (!playerStore.play && playerStore.playMusic?.id) {
          await playerStore.setPlay({ ...playerStore.playMusic });
        }
        break;
      }
      case 'pause': {
        if (playerStore.play) {
          await playerStore.handlePause();
        }
        break;
      }
      case 'next':
        await playerStore.nextPlay();
        break;
      case 'prev':
        await playerStore.prevPlay();
        break;
      case 'seek': {
        const position = num(payload?.position ?? payload, -1);
        if (position >= 0) {
          audioService.seek(position);
        }
        break;
      }
      case 'setVolume': {
        const volume = num(payload?.volume ?? payload, Number.NaN);
        if (Number.isFinite(volume)) {
          playerStore.setVolume(clamp(volume, 0, 1));
        }
        break;
      }
      case 'volumeUp':
        playerStore.increaseVolume(0.1);
        break;
      case 'volumeDown':
        playerStore.decreaseVolume(0.1);
        break;
      case 'toggleMute':
        playerStore.toggleMute();
        break;
      case 'togglePlayMode':
        // 顺序(0) → 单曲(1) → 随机(2) → 顺序；心动模式(3) 回落顺序
        await playerStore.togglePlayMode();
        break;
      case 'toggleFavorite': {
        const id = Number(playerStore.playMusic?.id);
        if (!id) break;
        if ((playerStore.favoriteList || []).map(Number).includes(id)) {
          playerStore.removeFromFavorite(id);
        } else {
          playerStore.addToFavorite(id);
        }
        break;
      }
      case 'playIndex': {
        const index = num(payload?.index ?? payload, -1);
        if (index >= 0 && index < (playerStore.playList?.length || 0)) {
          await playerStore.playAtIndex(index, true);
        }
        break;
      }
      default:
        console.warn('[RemoteControl] 未知指令:', action);
    }
  } catch (error) {
    console.error('[RemoteControl] 执行指令失败:', action, error);
  }

  // 指令生效后立刻补推一次，手机端不用等下一个 1s 周期
  pushState();
};

export function initRemoteControlBridge() {
  if (!isElectron || started) return;
  if (!window.api?.sendRemoteState) return;

  started = true;

  window.api.onRemoteCommand?.(({ action, payload }) => {
    void handleCommand(action, payload);
  });

  pushState();
  timer = setInterval(pushState, 1000);

  // 关键状态变化立即上报，减少手机端看到旧状态的窗口
  const playerStore = usePlayerStore();
  watch(
    () => [
      playerStore.playMusic?.id,
      playerStore.play,
      playerStore.getVolume(),
      playerStore.isMuted,
      playerStore.favoriteList?.length,
      playerStore.playListIndex,
      playerStore.playMode
    ],
    () => pushState()
  );
}

export function disposeRemoteControlBridge() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  started = false;
}
