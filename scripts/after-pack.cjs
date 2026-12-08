/**
 * electron-builder afterPack 钩子：裁剪安装包里用不到的重资源。
 *
 * 目标：把 win x64 安装包压进 100MB 以内（原 110.5MB）。
 * 只删不影响本应用功能的文件：
 *   - dxcompiler.dll        24.4MB  WebGPU(Dawn) 的 DX 着色器编译器，播放器不用 WebGPU
 *   - vk_swiftshader.dll     5.4MB  软件 Vulkan 兜底，无独显时才会被选中；DOM 界面不依赖 WebGL
 *   - vk_swiftshader_icd.json        上面 DLL 的 ICD 描述文件，一起删
 *
 * 注意：ffmpeg.dll（音频解码）、d3dcompiler_47.dll（ANGLE/D3D11）、icudtl.dat（Intl）
 * 都是必需文件，不要加进来。
 */
const fs = require('node:fs');
const path = require('node:path');

const REMOVABLE = ['dxcompiler.dll', 'vk_swiftshader.dll', 'vk_swiftshader_icd.json'];

module.exports = async (context) => {
  if (context.electronPlatformName !== 'win32') return;
  const appOutDir = context.appOutDir;
  let saved = 0;
  for (const name of REMOVABLE) {
    const file = path.join(appOutDir, name);
    try {
      const st = fs.statSync(file);
      fs.rmSync(file, { force: true });
      saved += st.size;
      console.log(`[after-pack] 已裁剪 ${name}（${(st.size / 1048576).toFixed(1)}MB）`);
    } catch {
      console.log(`[after-pack] 跳过不存在的 ${name}`);
    }
  }
  console.log(`[after-pack] 共裁剪 ${(saved / 1048576).toFixed(1)}MB`);
};
