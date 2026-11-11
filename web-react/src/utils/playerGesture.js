import { logWarn } from "./logger";

/**
 * installMobileTapGesture — 移动端统一的播放器点击手势。
 *
 * 背景：DPlayer 移动端的手势不统一且不可配置——
 *   - 画面中央底部有一个 50x50 的透明按钮（dplayer-mobile-play），
 *     点中即播放/暂停切换（竖屏握持时拇指恰好落在该区域，表现为
 *     「单击一下就暂停」）；
 *   - 画面其余区域点击是控制栏显隐。
 * 两者无配置可改（preventClickToggle 只在桌面分支生效）。
 *
 * 本模块在容器捕获阶段接管移动端的 click：双击（300ms 内两击）在画面
 * 任意位置切换播放/暂停；单击只显隐控制栏。捕获阶段 stopPropagation
 * 依 DOM 规范终止事件流，DPlayer 绑在目标元素上的监听不会执行。
 * 桌面端不受影响。
 *
 * @param {HTMLElement} container DPlayer 容器（.dplayer 元素）
 * @param {{ dp: () => object }} getDp 返回 DPlayer 实例（惰性，实例可能未就绪）
 * @returns {() => void} 清理函数
 */
export function installMobileTapGesture(container, getDp) {
  const isMobile =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    );
  if (!isMobile) return () => {};

  let lastTapAt = 0;
  let singleTapTimer = null;

  const onContainerClickCapture = (e) => {
    const dp = getDp();
    if (!dp?.template) return;
    // 控制栏内的交互（按钮/进度条/设置面板）不接管，保持原生行为
    if (dp.template.controller?.contains?.(e.target)) return;
    // 阻断 DPlayer 对画面区域的原生单击绑定（mobilePlayButton 的播放
    // 切换、videoWrap/controllerMask 的控制栏显隐）
    e.stopPropagation();

    const now = Date.now();
    if (now - lastTapAt < 300) {
      // 双击：切换播放/暂停
      clearTimeout(singleTapTimer);
      singleTapTimer = null;
      lastTapAt = 0;
      try {
        dp.toggle();
      } catch (err) {
        logWarn("[gesture] 双击切换播放失败:", err);
      }
      return;
    }
    lastTapAt = now;
    clearTimeout(singleTapTimer);
    singleTapTimer = setTimeout(() => {
      lastTapAt = 0;
      singleTapTimer = null;
      // 单击：显隐控制栏（controller.toggle = show/hide）
      try {
        dp.controller?.toggle();
      } catch (err) {
        logWarn("[gesture] 控制栏切换失败:", err);
      }
    }, 300);
  };

  container.addEventListener("click", onContainerClickCapture, true);
  return () => {
    if (singleTapTimer) clearTimeout(singleTapTimer);
    container.removeEventListener("click", onContainerClickCapture, true);
  };
}
