package com.algerkong.algermusicplayer;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 必须在 super.onCreate 之前注册：BridgeActivity.onCreate 末尾会执行 load()
        // 创建 bridge，之后 registerPlugin 就来不及了（表现为 plugin is not implemented）
        registerPlugin(BackgroundAudioPlugin.class);
        registerPlugin(StoragePermissionPlugin.class);
        registerPlugin(LocalMusicScannerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
