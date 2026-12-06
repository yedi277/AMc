package com.algerkong.algermusicplayer;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * 存储权限插件：按 API 级别申请正确的运行时权限。
 *
 * 别名按 API 拆分，避免混入当前 API 不可授予的旧权限（READ/WRITE_EXTERNAL_STORAGE
 * 在 33+ 上会被系统静默拒绝，混在同一别名里可能影响授权弹框）：
 *   media  —— API 33+（Android 13+）：READ_MEDIA_AUDIO
 *   legacy —— API 32-：READ_EXTERNAL_STORAGE（+28 以下还需 WRITE）
 *
 * 被永久拒绝（不再询问）时系统不再弹框，此时引导用户去系统设置手动开启。
 */
@CapacitorPlugin(
    name = "StoragePermission",
    permissions = {
        @Permission(strings = { Manifest.permission.READ_MEDIA_AUDIO }, alias = "media"),
        @Permission(
            strings = { Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE },
            alias = "legacy"
        )
    }
)
public class StoragePermissionPlugin extends Plugin {

    private static final String ALIAS_MEDIA = "media";
    private static final String ALIAS_LEGACY = "legacy";

    /** 按当前 API 级别检查对应权限是否已授予 */
    private boolean isGranted() {
        if (Build.VERSION.SDK_INT >= 33) {
            return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_MEDIA_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        }
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_EXTERNAL_STORAGE)
            == PackageManager.PERMISSION_GRANTED;
    }

    /** 当前 API 级别对应的音频读取权限字符串 */
    private String audioPermission() {
        return Build.VERSION.SDK_INT >= 33
            ? Manifest.permission.READ_MEDIA_AUDIO
            : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    @PluginMethod
    public void check(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", isGranted());
        call.resolve(ret);
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (isGranted()) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        String alias = Build.VERSION.SDK_INT >= 33 ? ALIAS_MEDIA : ALIAS_LEGACY;
        requestPermissionForAlias(alias, call, "permissionCallback");
    }

    @PermissionCallback
    private void permissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        boolean granted = isGranted();
        ret.put("granted", granted);
        if (!granted) {
            Activity activity = getActivity();
            boolean canAskAgain =
                activity != null && ActivityCompat.shouldShowRequestPermissionRationale(
                    activity, audioPermission());
            ret.put(
                "reason",
                canAskAgain
                    ? "用户拒绝了授权，重新扫描时会再次弹出"
                    : "权限被永久拒绝，需要在系统设置中手动开启「音乐和音频」"
            );
        }
        call.resolve(ret);
    }

    /** 打开本应用在系统设置中的详情页（可直接管理权限） */
    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("无法打开系统设置: " + e.getMessage());
        }
    }
}
