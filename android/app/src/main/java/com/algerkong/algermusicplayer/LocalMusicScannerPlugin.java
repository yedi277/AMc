package com.algerkong.algermusicplayer;

import android.Manifest;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.os.Build;
import android.provider.MediaStore;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 本地音乐扫描插件：走系统媒体库 MediaStore 查询全量音频。
 *
 * 背景：Android 11+ Scoped Storage 封死了共享存储的 raw 文件枚举，
 * @capacitor/filesystem 的 Directory.ExternalStorage 被官方标注为
 * "not accessible on Android 11 or newer"（readdir 只返回目录、返回不了文件）。
 * MediaStore 是读取其它应用媒体文件的唯一正规通道，
 * Android 13+ 需要 READ_MEDIA_AUDIO 授权。
 */
@CapacitorPlugin(name = "LocalMusicScanner")
public class LocalMusicScannerPlugin extends Plugin {

    private boolean isAudioPermissionGranted() {
        if (Build.VERSION.SDK_INT >= 33) {
            return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_MEDIA_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        }
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_EXTERNAL_STORAGE)
            == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void scanAudio(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", isAudioPermissionGranted());

        JSArray files = new JSArray();
        String error = null;
        String[] projection = {
            MediaStore.Audio.Media.DATA,
            MediaStore.Audio.Media.SIZE,
            MediaStore.Audio.Media.DATE_MODIFIED,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM
        };

        Cursor cursor = null;
        try {
            cursor = getContext().getContentResolver().query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                projection,
                null,
                null,
                null
            );
            while (cursor != null && cursor.moveToNext()) {
                String path = cursor.getString(0);
                if (path == null || path.isEmpty()) {
                    continue;
                }
                JSObject f = new JSObject();
                f.put("path", path);
                f.put("size", cursor.getLong(1));
                // DATE_MODIFIED 单位是秒，统一转毫秒
                f.put("mtime", cursor.getLong(2) * 1000L);
                // DURATION 单位毫秒，与播放器内部时长单位一致
                f.put("duration", cursor.getLong(3));
                f.put("title", cursor.getString(4));
                f.put("artist", cursor.getString(5));
                f.put("album", cursor.getString(6));
                files.put(f);
            }
        } catch (Exception e) {
            error = e.getMessage();
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }

        if (error != null) {
            ret.put("error", error);
        }
        ret.put("files", files);
        call.resolve(ret);
    }
}
