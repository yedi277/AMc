package com.algerkong.algermusicplayer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 后台播放前台服务：
 * 锁屏/黑屏后保持进程为前台服务级别（mediaPlayback 类型）并持有部分唤醒锁，
 * 避免 WebView 音频因进程被冻结/休眠而中断。
 *
 * 媒体会话集成（正常版）：
 * 持有真正的 MediaSessionCompat + MediaStyle 媒体通知，有线/无线耳机线控、
 * 蓝牙 AVRCP、锁屏媒体控件经系统媒体通道路由到本会话，再回传给 JS 播放层。
 * 只有 JS 调用 updateMetadata/updatePlaybackState（正常版）后媒体会话才激活，
 * 专用版不调用，行为与旧版完全一致。
 */
public class BackgroundAudioService extends Service {

    private static final String CHANNEL_ID = "background_audio";
    private static final int NOTIFICATION_ID = 10086;
    private static final String TAG = "AMP-Media";

    /**
     * 通知按钮动作：用 PendingIntent.getService 直达本服务。
     * 不再走 androidx MediaButtonReceiver 广播链路——那条链路在部分 ROM
     * （如海信 A5Pro）上会拉起/回收进程，表现为「点通知按钮 App 被关掉」。
     */
    public static final String ACTION_TOGGLE = "com.algerkong.algermusicplayer.MEDIA_TOGGLE";
    public static final String ACTION_NEXT = "com.algerkong.algermusicplayer.MEDIA_NEXT";
    public static final String ACTION_PREV = "com.algerkong.algermusicplayer.MEDIA_PREV";

    private PowerManager.WakeLock wakeLock;

    /** 媒体会话：耳机线控/蓝牙 AVRCP/锁屏控件 */
    private MediaSessionCompat mediaSession;
    /** JS 层是否已推送过歌曲信息（决定通知是否用 MediaStyle 带控制按钮） */
    private static volatile boolean sHasMetadata = false;
    /** 缓存的歌曲文本信息（重建元数据用） */
    private static volatile String sTitle = "";
    private static volatile String sArtist = "";
    private static volatile String sAlbum = "";
    private static volatile long sDurationMs = 0;
    /** 缓存最近播放状态（服务重启/晚启时补推用） */
    private static volatile boolean sPlaying = false;
    private static volatile long sLastPositionMs = 0;
    /** 当前歌曲封面 URL 与已下载的封面位图（系统媒体卡大图） */
    private static volatile String sArtworkUrl = "";
    private static volatile String sLoadedArtUrl = "";
    private static volatile Bitmap sArtBitmap;
    /** 主线程 handler：封面下载完成后回到主线程刷新会话/通知 */
    private static final Handler sMainHandler = new Handler(Looper.getMainLooper());

    /** 元数据本地持久化（进程被杀后服务 START_STICKY 重启仍能恢复媒体卡，不再空壳） */
    private static final String PREF_NAME = "amp_media_meta";
    private static final String PREF_TITLE = "title";
    private static final String PREF_ARTIST = "artist";
    private static final String PREF_ALBUM = "album";
    private static final String PREF_DURATION = "durationMs";
    private static final String PREF_ARTWORK = "artworkUrl";
    /** JS 控制事件回传通道（由 BackgroundAudioPlugin.load() 注入） */
    private static volatile BackgroundAudioPlugin sPlugin;
    /** 服务实例引用（notifyMetadata/notifyPlaybackState 静态入口用） */
    private static volatile BackgroundAudioService selfInstance;
    /** 服务是否在运行（JS 判断是否需要自动拉起） */
    private static volatile boolean sRunning = false;

    public static void setPluginInstance(BackgroundAudioPlugin plugin) {
        sPlugin = plugin;
    }

    public static boolean isRunning() {
        return sRunning;
    }

    /** 控制事件回传 JS：play / pause / next / prev / seek；返回是否成功送达 */
    private boolean emitControl(String action, double seekMs) {
        BackgroundAudioPlugin plugin = sPlugin;
        if (plugin == null) {
            Log.w(TAG, "emitControl 跳过（插件未注入）: " + action);
            return false;
        }
        try {
            plugin.emitMediaControl(action, seekMs);
            return true;
        } catch (Throwable t) {
            // WebView/桥接已销毁时 notifyListeners 可能抛异常：
            // 这里必须吞掉，否则异常沿媒体会话回调冒到主线程直接崩掉整个进程
            Log.e(TAG, "emitControl 失败: " + action, t);
            return false;
        }
    }

    /** 处理通知按钮动作（服务已被拉起，动作随 Intent 传入） */
    private void handleMediaAction(String action) {
        Log.d(TAG, "通知按钮动作: " + action);
        try {
            if (ACTION_TOGGLE.equals(action)) {
                boolean target = !sPlaying;
                sPlaying = target;
                refreshNotification();
                if (!emitControl(target ? "play" : "pause", 0)) {
                    // JS 侧不可用（App 进程/界面已不在）：把 App 拉起来，
                    // 由前台恢复逻辑继续播放，避免按钮点了没反应
                    openAppFromService();
                }
            } else if (ACTION_NEXT.equals(action)) {
                if (!emitControl("next", 0)) openAppFromService();
            } else if (ACTION_PREV.equals(action)) {
                if (!emitControl("prev", 0)) openAppFromService();
            }
        } catch (Throwable t) {
            Log.e(TAG, "处理通知按钮动作失败", t);
        }
    }

    private void openAppFromService() {
        try {
            contentPendingIntent().send();
        } catch (Throwable t) {
            Log.e(TAG, "拉起 App 失败", t);
        }
    }

    /** 点击通知主体：打开 App（缺失时部分 ROM 会做「无目标」回收动作） */
    private PendingIntent contentPendingIntent() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.setAction(Intent.ACTION_MAIN);
        intent.addCategory(Intent.CATEGORY_LAUNCHER);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(this, 1000, intent, flags);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        sRunning = true;
        selfInstance = this;
        // 进程被系统回收后服务 START_STICKY 重启时，静态缓存全空 → 媒体卡会变成
        // 没有歌名的空壳。启动即从本地持久化恢复上次歌曲信息。
        restoreMetaFromPrefs();

        // Android 8.0+ 需要通知渠道，IMPORTANCE_LOW 不出声、不弹横幅
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "后台播放",
                    NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("保持音乐在锁屏后继续播放");
            channel.setShowBadge(false);
            NotificationManager nm =
                    (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }

        initMediaSession();
    }

    /** 从本地持久化恢复上次歌曲信息（进程重启后媒体卡不再空壳）；JS 已推过则不覆盖 */
    private void restoreMetaFromPrefs() {
        try {
            if (sTitle != null && !sTitle.isEmpty()) return;
            SharedPreferences sp = getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
            String title = sp.getString(PREF_TITLE, "");
            if (title == null || title.isEmpty()) return;
            sTitle = title;
            sArtist = sp.getString(PREF_ARTIST, "");
            sAlbum = sp.getString(PREF_ALBUM, "");
            sDurationMs = sp.getLong(PREF_DURATION, 0);
            sArtworkUrl = sp.getString(PREF_ARTWORK, "");
            sHasMetadata = true;
            Log.d(TAG, "本地恢复媒体卡信息: title=" + title + " artwork=" + sArtworkUrl);
            ensureArtworkLoaded();
        } catch (Throwable t) {
            Log.e(TAG, "恢复媒体卡信息失败", t);
        }
    }

    private void initMediaSession() {        try {
            mediaSession = new MediaSessionCompat(this, "AlgerMusicPlayer");
            mediaSession.setCallback(new MediaSessionCompat.Callback() {
                @Override
                public void onPlay() {
                    emitControl("play", 0);
                }

                @Override
                public void onPause() {
                    emitControl("pause", 0);
                }

                @Override
                public void onSkipToNext() {
                    emitControl("next", 0);
                }

                @Override
                public void onSkipToPrevious() {
                    emitControl("prev", 0);
                }

                @Override
                public void onSeekTo(long pos) {
                    emitControl("seek", pos);
                }
            });
            mediaSession.setActive(true);
            // 会话绑定启动页：系统媒体卡/锁屏控件「点卡片」能回到 App，
            // 缺这个（dumpsys 里 launchIntent=null）时部分 ROM 会直接回收 App
            try {
                mediaSession.setSessionActivity(contentPendingIntent());
            } catch (Exception e) {
                Log.e(TAG, "setSessionActivity 失败", e);
            }
            Log.d(TAG, "MediaSession 初始化成功");
        } catch (Exception e) {
            mediaSession = null;
            Log.e(TAG, "MediaSession 初始化失败", e);
        }
        try {
            // 耳机媒体键（KEYCODE_MEDIA_*）经 MediaButtonReceiver 路由到本会话。
            // 独立容错：个别 ROM 上该步骤失败不应拖垮媒体会话本体
            if (mediaSession != null) {
                mediaSession.setMediaButtonReceiver(
                        androidx.media.session.MediaButtonReceiver.buildMediaButtonPendingIntent(
                                this, PlaybackStateCompat.ACTION_PLAY_PAUSE));
            }
        } catch (Exception e) {
            Log.e(TAG, "setMediaButtonReceiver 失败（线控可能不可用）", e);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForegroundWithNotification();

        // 通知按钮：PendingIntent.getService 直达本服务，动作在 Intent 里
        String action = intent == null ? null : intent.getAction();
        if (action != null) {
            handleMediaAction(action);
        }

        // 时序兜底：首次播放时 JS 先拉服务、立即推元数据，而 startForegroundService
        // 异步，notifyMetadata 到达时服务尚未 onCreate 只能缓存文本被跳过。
        // 若不在启动后补推，第一首歌的媒体卡丢失（表现为第二首歌才出现）
        if (sHasMetadata && mediaSession != null) {
            try {
                ensureArtworkLoaded();
                applyMetadata();
                applyPlaybackState(sPlaying, sLastPositionMs);
                refreshNotification();
                Log.d(TAG, "服务启动补推缓存媒体状态: title=" + sTitle + " playing=" + sPlaying);
            } catch (Exception ignored) {
                Log.e(TAG, "服务启动补推缓存媒体状态失败", ignored);
            }
        }

        // 部分唤醒锁：防止 CPU 休眠导致音频中断（不点亮屏幕）
        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,
                        "AlgerMusicPlayer:BackgroundAudio");
                wakeLock.setReferenceCounted(false);
            }
        }
        if (wakeLock != null && !wakeLock.isHeld()) {
            // 10 小时上限兜底，正常由 stopService 提前释放
            wakeLock.acquire(10 * 60 * 60 * 1000L);
        }

        return START_STICKY;
    }

    private void startForegroundWithNotification() {
        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification,
                        android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            Log.d(TAG, "前台服务通知已发布: hasMetadata=" + sHasMetadata);
        } catch (Exception e) {
            Log.e(TAG, "startForeground 失败", e);
        }
    }

    private Notification buildNotification() {
        NotificationCompat.Builder builder =
                new NotificationCompat.Builder(this, CHANNEL_ID)
                        .setSmallIcon(android.R.drawable.ic_media_play)
                        .setOngoing(true)
                        .setOnlyAlertOnce(true);

        if (sHasMetadata && mediaSession != null) {
            // MediaStyle 媒体通知：系统媒体组件样式 + 三个紧凑按钮（上一首/播放暂停/下一首）
            androidx.media.app.NotificationCompat.MediaStyle style =
                    new androidx.media.app.NotificationCompat.MediaStyle()
                            .setMediaSession(mediaSession.getSessionToken())
                            .setShowActionsInCompactView(0, 1, 2);
            builder.setStyle(style)
                    // 必填标题/正文：MediaStyle 下系统优先用会话元数据渲染，但部分 ROM
                    // （如 ColorOS）会读通知自身的 extras，缺了就是一张没有歌名的空卡
                    .setContentTitle(sTitle)
                    .setContentText(sArtist)
                    .setSubText(sAlbum)
                    .setContentIntent(contentPendingIntent())
                    .addAction(new NotificationCompat.Action(
                            android.R.drawable.ic_media_previous, "上一首",
                            servicePendingIntent(ACTION_PREV, 1001)))
                    .addAction(new NotificationCompat.Action(
                            sPlaying
                                    ? android.R.drawable.ic_media_pause
                                    : android.R.drawable.ic_media_play,
                            sPlaying ? "暂停" : "播放",
                            servicePendingIntent(ACTION_TOGGLE, 1002)))
                    .addAction(new NotificationCompat.Action(
                            android.R.drawable.ic_media_next, "下一首",
                            servicePendingIntent(ACTION_NEXT, 1003)))
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);
            // 封面大图标：媒体卡没有封面同样显得空
            if (sArtBitmap != null) {
                builder.setLargeIcon(sArtBitmap);
            }
        } else {
            builder.setContentTitle("AlgerMusicPlayer")
                    .setContentText("后台播放已开启，锁屏后音乐不会中断")
                    .setContentIntent(contentPendingIntent());
        }
        return builder.build();
    }

    /**
     * 通知按钮 PendingIntent：直接投递给本服务（getService），
     * 不经 androidx MediaButtonReceiver 广播——后者在部分 ROM 上会连带回收进程。
     */
    private PendingIntent servicePendingIntent(String action, int requestCode) {
        Intent intent = new Intent(this, BackgroundAudioService.class);
        intent.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        // Android 8+ 后台启动普通服务受限：用 getForegroundService，
        // onStartCommand 会立即 startForeground 满足要求
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(this, requestCode, intent, flags);
        }
        return PendingIntent.getService(this, requestCode, intent, flags);
    }

    // ==================== JS 调用入口（经 BackgroundAudioPlugin 转发） ====================

    /** JS 推送歌曲信息：title / artist / album / durationMs / artworkUrl */
    public static void notifyMetadata(String title, String artist, String album, long durationMs,
                                      String artworkUrl) {
        sHasMetadata = true;
        sTitle = title == null ? "" : title;
        sArtist = artist == null ? "" : artist;
        sAlbum = album == null ? "" : album;
        sDurationMs = durationMs;
        sArtworkUrl = artworkUrl == null ? "" : artworkUrl;
        Log.d(TAG, "notifyMetadata 收到: title=" + sTitle + " self=" + (selfInstance != null));
        BackgroundAudioService self = selfInstance;
        if (self == null || self.mediaSession == null) {
            Log.w(TAG, "notifyMetadata 跳过: self=" + (self != null)
                    + " mediaSession=" + (self != null ? self.mediaSession : "无服务实例"));
            return;
        }
        try {
            self.ensureArtworkLoaded();
            self.applyMetadata();
            self.refreshNotification();
            Log.d(TAG, "元数据已应用并刷新通知");
        } catch (Exception ignored) {
            Log.e(TAG, "应用元数据异常", ignored);
            // 媒体会话异常不影响播放
        }
    }

    /** 封面变更时后台下载；下载完成回主线程写入会话并刷新通知/媒体卡大图 */
    private void ensureArtworkLoaded() {
        final String url = sArtworkUrl;
        if (url == null || url.isEmpty()) {
            sArtBitmap = null;
            sLoadedArtUrl = "";
            return;
        }
        if (url.equals(sLoadedArtUrl)) return;
        if (!url.startsWith("http")) {
            // data:/local:// 等无法用 HttpURLConnection 取，只保留 URI 交给系统自行解析
            sLoadedArtUrl = url;
            sArtBitmap = null;
            return;
        }
        sLoadedArtUrl = url;
        new Thread(() -> {
            final Bitmap bmp = downloadBitmap(url);
            if (bmp == null) return;
            sMainHandler.post(() -> {
                if (selfInstance == null || !url.equals(sArtworkUrl)) return; // 期间换歌则丢弃
                sArtBitmap = bmp;
                try {
                    applyMetadata();
                    refreshNotification();
                    Log.d(TAG, "封面已应用: " + url);
                } catch (Throwable t) {
                    Log.e(TAG, "应用封面失败", t);
                }
            });
        }, "amp-artwork").start();
    }

    /** 下载封面并缩放到 512px 内（媒体卡/通知大图够用，避免大图占内存） */
    private static Bitmap downloadBitmap(String urlStr) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setInstanceFollowRedirects(true);
            conn.connect();
            if (conn.getResponseCode() != 200) {
                Log.w(TAG, "封面下载失败 HTTP " + conn.getResponseCode() + ": " + urlStr);
                return null;
            }
            Bitmap src;
            try (InputStream in = conn.getInputStream()) {
                src = BitmapFactory.decodeStream(in);
            }
            if (src == null) return null;
            int max = 512;
            int w = src.getWidth();
            int h = src.getHeight();
            if (w <= max && h <= max) return src;
            float scale = Math.min((float) max / w, (float) max / h);
            return Bitmap.createScaledBitmap(src,
                    Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), true);
        } catch (Throwable t) {
            Log.w(TAG, "封面下载异常: " + urlStr, t);
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    /** 用缓存的文本信息 + 当前时长 + 封面构建媒体元数据 */
    private void applyMetadata() {
        if (mediaSession == null) return;
        MediaMetadataCompat.Builder mb = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, sTitle)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, sArtist)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, sAlbum);
        if (sDurationMs > 0) {
            mb.putLong(MediaMetadataCompat.METADATA_KEY_DURATION, sDurationMs);
        }
        if (!sArtworkUrl.isEmpty()) {
            mb.putString(MediaMetadataCompat.METADATA_KEY_ALBUM_ART_URI, sArtworkUrl);
            mb.putString(MediaMetadataCompat.METADATA_KEY_ART_URI, sArtworkUrl);
        }
        if (sArtBitmap != null) {
            mb.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, sArtBitmap);
            mb.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, sArtBitmap);
            mb.putBitmap(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON, sArtBitmap);
        }
        mediaSession.setMetadata(mb.build());
    }

    /** JS 推送播放状态：playing / positionMs / durationMs */
    public static void notifyPlaybackState(boolean playing, long positionMs, long durationMs) {
        sPlaying = playing;
        if (positionMs > 0) {
            sLastPositionMs = positionMs;
        }
        Log.d(TAG, "notifyPlaybackState: playing=" + playing + " pos=" + positionMs);
        BackgroundAudioService self = selfInstance;
        if (self == null || self.mediaSession == null) {
            Log.w(TAG, "notifyPlaybackState 跳过: self=" + (self != null)
                    + " mediaSession=" + (self != null ? self.mediaSession : "无服务实例"));
            return;
        }
        try {
            self.applyPlaybackState(playing, positionMs);
            // 播放状态推送时同步修正歌曲时长（audio.duration 就绪后最准确）
            if (durationMs > 0 && durationMs != sDurationMs) {
                sDurationMs = durationMs;
                self.applyMetadata();
            }
            self.refreshNotification();
        } catch (Exception ignored) {
            // 媒体会话异常不影响播放
        }
    }

    /** 构建并应用到媒体会话的播放状态（notifyPlaybackState 与服务启动补推共用） */
    private void applyPlaybackState(boolean playing, long positionMs) {
        if (mediaSession == null) return;
        long actions = PlaybackStateCompat.ACTION_PLAY
                | PlaybackStateCompat.ACTION_PAUSE
                | PlaybackStateCompat.ACTION_PLAY_PAUSE
                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                | PlaybackStateCompat.ACTION_SEEK_TO;
        PlaybackStateCompat.Builder ps = new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(
                        playing
                                ? PlaybackStateCompat.STATE_PLAYING
                                : PlaybackStateCompat.STATE_PAUSED,
                        positionMs,
                        playing ? 1f : 0f);
        mediaSession.setPlaybackState(ps.build());
    }

    private void refreshNotification() {
        NotificationManager nm =
                (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            try {
                nm.notify(NOTIFICATION_ID, buildNotification());
            } catch (Exception ignored) {
                // 通知刷新失败不影响播放
            }
        }
    }

    @Override
    public void onDestroy() {
        sRunning = false;
        selfInstance = null;
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) {
                // 忽略释放异常
            }
            mediaSession = null;
        }
        if (wakeLock != null && wakeLock.isHeld()) {
            wakeLock.release();
            wakeLock = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
