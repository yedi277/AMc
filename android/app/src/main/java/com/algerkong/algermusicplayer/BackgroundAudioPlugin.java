package com.algerkong.algermusicplayer;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 后台播放开关插件：由渲染层设置页通过 Capacitor.Plugins.BackgroundAudio 调用。
 */
@CapacitorPlugin(name = "BackgroundAudio")
public class BackgroundAudioPlugin extends Plugin {

    @Override
    public void load() {
        // 注入服务侧回传通道：媒体会话控制事件 → notifyListeners → JS
        BackgroundAudioService.setPluginInstance(this);
    }

    /** 服务回调 JS 的唯一入口：耳机/通知栏控制事件 */
    public void emitMediaControl(String action, double seekMs) {
        // App 界面/桥接已不在时（进程被回收后仅剩服务、WebView 已销毁），
        // notifyListeners 会抛异常；必须在此拦掉，不能让异常冒到媒体会话回调线程
        if (bridge == null) {
            android.util.Log.w("AMP-Media", "emitMediaControl 跳过：bridge 为空 " + action);
            return;
        }
        try {
            JSObject data = new JSObject();
            data.put("action", action);
            data.put("seekTime", seekMs);
            notifyListeners("mediaControl", data);
        } catch (Throwable t) {
            android.util.Log.e("AMP-Media", "emitMediaControl 失败: " + action, t);
        }
    }

    @PluginMethod
    public void enable(PluginCall call) {
        requestNotificationPermissionIfNeeded();
        Intent intent = new Intent(getContext(), BackgroundAudioService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(intent);
        } else {
            getContext().startService(intent);
        }
        call.resolve();
    }

    /** Android 13+ 通知运行时权限：未授权则弹系统授权框（媒体通知/锁屏控件依赖）。 */
    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < 33) return;
        Activity activity = bridge != null ? bridge.getActivity() : null;
        if (activity == null || activity.isFinishing()) return;
        if (ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                    activity, new String[] {Manifest.permission.POST_NOTIFICATIONS}, 2001);
        }
    }

    @PluginMethod
    public void disable(PluginCall call) {
        getContext().stopService(new Intent(getContext(), BackgroundAudioService.class));
        call.resolve();
    }

    /**
     * JS 推送歌曲信息到原生媒体会话（正常版）：
     * 耳机线控、蓝牙 AVRCP、锁屏媒体控件据此显示歌曲信息。
     */
    @PluginMethod
    public void updateMetadata(PluginCall call) {
        String title = call.getString("title");
        String artist = call.getString("artist");
        String album = call.getString("album");
        Double durationMs = call.getDouble("durationMs");
        String artworkUrl = call.getString("artworkUrl");
        android.util.Log.d("AMP-Media", "plugin.updateMetadata 收到: " + title
                + " artwork=" + artworkUrl);
        // 未开启前台服务时自动拉起：媒体会话必须挂在运行中的服务上
        if (!BackgroundAudioService.isRunning()) {
            startServiceInternal();
        }
        persistMeta(title, artist, album, durationMs, artworkUrl);
        BackgroundAudioService.notifyMetadata(
                title, artist, album,
                durationMs == null ? 0 : durationMs.longValue(),
                artworkUrl);
        call.resolve();
    }

    /**
     * 元数据落盘：进程被系统回收后服务重启（START_STICKY）时靠它恢复媒体卡，
     * 否则静态缓存全空，通知栏/控制中心只剩一张没有歌名的空卡。
     */
    private void persistMeta(String title, String artist, String album,
                             Double durationMs, String artworkUrl) {
        try {
            getContext()
                    .getSharedPreferences("amp_media_meta", Context.MODE_PRIVATE)
                    .edit()
                    .putString("title", title == null ? "" : title)
                    .putString("artist", artist == null ? "" : artist)
                    .putString("album", album == null ? "" : album)
                    .putLong("durationMs", durationMs == null ? 0 : durationMs.longValue())
                    .putString("artworkUrl", artworkUrl == null ? "" : artworkUrl)
                    .apply();
        } catch (Throwable t) {
            android.util.Log.w("AMP-Media", "持久化元数据失败", t);
        }
    }

    /**
     * JS 推送播放状态到原生媒体会话（正常版）：
     * playing / positionMs / durationMs，耳机播放暂停键按此状态切换。
     * 任何状态推送都确保服务运行：激进 ROM 会杀前台服务，服务死亡后 JS 不知道，
     * 此处靠下一次播放/暂停操作把服务救活（onStartCommand 会补推缓存元数据恢复媒体卡）。
     */
    @PluginMethod
    public void updatePlaybackState(PluginCall call) {
        Boolean playing = call.getBoolean("playing");
        Double positionMs = call.getDouble("positionMs");
        Double durationMs = call.getDouble("durationMs");
        android.util.Log.d("AMP-Media", "plugin.updatePlaybackState 收到: playing=" + playing);
        if (!BackgroundAudioService.isRunning()) {
            startServiceInternal();
        }
        BackgroundAudioService.notifyPlaybackState(
                Boolean.TRUE.equals(playing),
                positionMs == null ? 0 : positionMs.longValue(),
                durationMs == null ? 0 : durationMs.longValue());
        call.resolve();
    }

    private void startServiceInternal() {
        try {
            Intent intent = new Intent(getContext(), BackgroundAudioService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
        } catch (Exception ignored) {
            // 服务拉起失败不影响播放
        }
    }

    /**
     * 请求电池优化豁免：激进 ROM 会在锁屏后冻结/杀掉无豁免的 App，
     * 导致前台服务 + 唤醒锁仍被中断。已在豁免名单则直接返回，不弹窗。
     */
    @PluginMethod
    public void requestBatteryExemption(PluginCall call) {
        PowerManager pm =
                (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
        String pkg = getContext().getPackageName();
        if (pm != null && pm.isIgnoringBatteryOptimizations(pkg)) {
            call.resolve();
            return;
        }
        try {
            Intent intent =
                    new Intent(
                            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:" + pkg));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception e) {
            call.reject("请求电池优化豁免失败: " + e.getMessage());
            return;
        }
        call.resolve();
    }
}
