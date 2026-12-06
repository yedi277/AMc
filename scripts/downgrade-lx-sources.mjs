/**
 * 构建后处理：把 lx-sources 预置音源脚本转译到 ES2019（Chrome 79 语法基线）。
 *
 * 背景：目标机型（海信 A5Pro）WebView 内核为 Chrome 79，不认识 `?.`（可选链）、
 * `??`（空值合并，均为 Chrome 80+）等新语法。第三方 LX 脚本是原样字符串进沙箱
 * Worker 的，解析到新语法直接 SyntaxError → 安装期探测拒绝 → 预置源装不上
 * （表现为专用版音源列表只剩 1 个）。
 *
 * 用法：electron-vite build 之后自动运行（已挂在 npm run build 里）。
 * 默认处理 electron-vite 的 out/renderer/lx-sources 与 webDir 的
 * src/renderer/dist/lx-sources（存在哪个处理哪个），也可传目录参数覆盖。
 */
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { transform } from 'esbuild';

const DEFAULT_DIRS = [
  resolve(process.argv[2] || 'out/renderer/lx-sources'),
  resolve('src/renderer/dist/lx-sources')
];

/** Chrome 80+ 语法特征快检，没有就直接跳过（省时且避免无谓重排代码） */
const MODERN_SYNTAX = [
  /\?\./, // 可选链 a?.b
  /\?\?/, // 空值合并 a ?? b
  /(?:\|\||&&|\?\?)=/, // 逻辑赋值 a ||= b
  /\?\d+n\b/ // BigInt 字面量（粗略，误跳过无害——只影响是否转译）
];

/** esbuild transform 固定参数：只降语法，不改名不压缩，保留逻辑原样 */
const TRANSFORM_OPTS = {
  target: ['es2019'],
  loader: 'js',
  minify: false,
  keepNames: true,
  sourcemap: false,
  legalComments: 'none'
};

/** 单个目录的转译，目录不存在静默跳过（如尚未拷贝 dist 时） */
async function processDir(dir) {
  try {
    await stat(dir);
  } catch {
    console.log(`[lx-downgrade] ${dir}: 不存在，跳过`);
    return;
  }
  const files = (await readdir(dir)).filter((f) => f.endsWith('.js'));
  let changed = 0;

  for (const name of files) {
    const path = join(dir, name);
    const code = await readFile(path, 'utf8');
    if (!MODERN_SYNTAX.some((re) => re.test(code))) {
      console.log(`[lx-downgrade] ${name}: 无新语法，跳过`);
      continue;
    }
    try {
      const result = await transform(code, TRANSFORM_OPTS);
      await writeFile(path, result.code, 'utf8');
      changed++;
      console.log(
        `[lx-downgrade] ${name}: ${code.length} -> ${result.code.length} 字节，已转译到 ES2019`
      );
    } catch (error) {
      // 转译失败必须让构建挂掉：宁可构建报错，也不能静默放过装不上的脚本
      console.error(`[lx-downgrade] ${name}: 转译失败`, error);
      process.exitCode = 1;
    }
  }
  console.log(`[lx-downgrade] ${dir}: ${changed}/${files.length} 个文件已转译`);
}

for (const dir of DEFAULT_DIRS) await processDir(dir);
