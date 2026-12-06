/**
 * 音源脚本语法降级：把 Chrome 80+ 语法转译为 Chrome 79 可解析的等价代码。
 *
 * 背景：目标机型 WebView 为 Chrome 79，不认识 `?.`（可选链）、`??`（空值合并）等
 * Chrome 80+ 语法。App 内通过 URL 导入的第三方脚本无法预知语法年代，若含新语法，
 * 沙箱 Worker 解析直接 SyntaxError → 安装被拒。
 *
 * 策略：
 * - 先做廉价正则快检，没有新语法特征直接原样返回（预置脚本构建期已转译，
 *   永远走这条快路径，sucrase 代码块不会被加载）；
 * - 有特征才动态 import sucrase 转译（约 1MB 代码只在真正需要时加载）；
 * - 转译失败（极端语法/解析错误）原样返回，交给安装期沙箱探测给出真实报错。
 */

/** Chrome 80+ 语法特征 */
const MODERN_SYNTAX = [
  /\?\./, // 可选链
  /\?\?/, // 空值合并
  /(?:\|\||&&|\?\?)=/ // 逻辑赋值
];

let sucrasePromise: Promise<typeof import('sucrase')> | null = null;

const loadSucrase = () => {
  sucrasePromise ||= import('sucrase');
  return sucrasePromise;
};

/**
 * 返回 Chrome 79 兼容的脚本源码。
 * 无新语法时同步返回原串（同一引用）；有新语法时异步转译。
 */
export const downgradeModernSyntax = async (source: string): Promise<string> => {
  if (!MODERN_SYNTAX.some((re) => re.test(source))) return source;

  try {
    const { transform } = await loadSucrase();
    // transforms: [] 表示不做 JSX/TS 等方言转换，仅应用默认 ES 语法降级
    // （disableESTransforms 默认 false：可选链/空值合并/类字段等会被降级）
    const result = transform(source, {
      transforms: [],
      filePath: 'music-source.js',
      production: true
    });
    return result.code;
  } catch (error) {
    // 转译失败不拦截入库流程：原样交给沙箱探测，由它给出准确的装载错误
    console.warn('[语法降级] 转译失败，使用原始源码继续:', error);
    return source;
  }
};
