/**
 * 安卓物理返回键的自绘面板关闭回调栈（LIFO）。
 *
 * naive-ui 弹层（n-modal/n-drawer 等）由 App.vue 的 Escape 派发兜底，
 * 而自绘面板（全屏歌词页、移动端播放设置等）不在其检测范围内：
 * 各组件在挂载时通过 addBackHandler 注册「面板开着则关闭」的回调，
 * 返回键按下时 consumeBack 从栈顶依次尝试，谁消费了本次返回谁返回 true。
 */

type BackHandler = () => boolean;

const stack: BackHandler[] = [];

/** 注册返回键回调，返回移除函数（onUnmounted 时调用） */
export const addBackHandler = (handler: BackHandler): (() => void) => {
  stack.push(handler);
  return () => {
    const index = stack.indexOf(handler);
    if (index >= 0) stack.splice(index, 1);
  };
};

/** 从栈顶依次尝试关闭自绘面板；有面板消费本次返回时返回 true */
export const consumeBack = (): boolean => {
  for (let i = stack.length - 1; i >= 0; i--) {
    try {
      if (stack[i]()) return true;
    } catch {
      // 单个回调异常不阻断其余
    }
  }
  return false;
};
