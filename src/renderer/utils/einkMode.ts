/**
 * E-lnk 墨水屏模式
 * 针对墨水屏 / 低性能设备: 移除全部动画、过渡、阴影、毛玻璃等渲染负担,
 * 交互即时响应, 减少整屏刷新次数。
 */

const STYLE_ID = 'e-ink-mode-style';
const CLASS_NAME = 'e-ink-mode';

const CSS = `
/* E-lnk 模式: 移除动画与过渡, 交互即时呈现 */
.e-ink-mode *,
.e-ink-mode *::before,
.e-ink-mode *::after {
  animation: none !important;
  animation-duration: 0s !important;
  transition: none !important;
  transition-duration: 0s !important;
  box-shadow: none !important;
  text-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  filter: none !important;
  will-change: auto !important;
}
/* 禁用平滑滚动, 列表瞬时定位 */
.e-ink-mode {
  scroll-behavior: auto !important;
}
.e-ink-mode * {
  scroll-behavior: auto !important;
  overscroll-behavior: auto !important;
}
/* 图片立即呈现, 不做淡入 */
.e-ink-mode img {
  opacity: 1 !important;
}
/* 骨架屏/占位动画去除, 直接显示占位底色 */
.e-ink-mode .n-skeleton {
  background: rgba(128, 128, 128, 0.2) !important;
}
/* 列表 hover 高亮在触摸设备无意义, 去除以减少重绘 */
.e-ink-mode .n-list-item:hover,
.e-ink-mode .n-list-item:hover * {
  background-color: inherit !important;
  color: inherit !important;
}
`;

export const isEInkMode = (): boolean => {
  try {
    return document.documentElement.classList.contains(CLASS_NAME);
  } catch {
    return false;
  }
};

export const applyEInkMode = (on: boolean): void => {
  try {
    const root = document.documentElement;
    if (on) {
      root.classList.add(CLASS_NAME);
      if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = CSS;
        document.head.appendChild(style);
      }
    } else {
      root.classList.remove(CLASS_NAME);
      const style = document.getElementById(STYLE_ID);
      if (style) style.remove();
    }
  } catch {
    // 忽略 DOM 异常
  }
};
