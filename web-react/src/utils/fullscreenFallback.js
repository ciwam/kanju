import { logWarn } from "./logger";

/**
 * installFullscreenFallback — 全屏按钮的可靠回退。
 *
 * 背景：DPlayer 的控制栏全屏按钮走 container.requestFullscreen()（原生
 * 全屏）。在以下环境该调用会被拒绝且**无任何 UI 反馈**：
 *   - iPhone Safari：不支持非 video 元素原生全屏（Permissions check failed）；
 *   - 嵌入面板/受权限策略限制的浏览器环境；
 * 用户感知为「点全屏没效果」。
 *
 * 本模块捕获阶段接管该按钮：先尝试原生 requestFullscreen，Promise 被
 * 拒绝（或同步抛错）时回退为 CSS web 全屏——DPlayer 自带的
 * dplayer-fulled（fixed 铺满视口）+ body 锁滚动，与横屏自动全屏
 * （useOrientationFullscreen）共用同一视觉状态。
 *
 * @param {HTMLElement} container DPlayer 容器（.dplayer 元素）
 * @param {{ dp: () => object }} getDp 返回 DPlayer 实例
 * @returns {() => void} 清理函数
 */
export function installFullscreenFallback(container, getDp) {
  const el = () => container.querySelector(".dplayer-full");

  const onFullClickCapture = (e) => {
    const btn = el();
    if (!btn || !btn.contains(e.target)) return;
    const dp = getDp();
    if (!dp?.container) return;

    // 已在 CSS web 全屏中：本按钮切换为退出
    if (dp.container.classList.contains("dplayer-fulled")) {
      e.stopPropagation();
      dp.container.classList.remove("dplayer-fulled");
      document.body.classList.remove("dplayer-web-fullscreen-fix");
      return;
    }

    e.stopPropagation();
    const dpEl = dp.container;

    const enterWebFullscreen = () => {
      dpEl.classList.add("dplayer-fulled");
      document.body.classList.add("dplayer-web-fullscreen-fix");
      logWarn("[fs] 原生全屏不可用，回退 CSS web 全屏");
    };

    const tryNative = () => {
      try {
        const p = dpEl.requestFullscreen
          ? dpEl.requestFullscreen()
          : dpEl.webkitRequestFullscreen
            ? dpEl.webkitRequestFullscreen()
            : null;
        if (p && p.catch) {
          p.catch(() => enterWebFullscreen());
        } else if (p === null) {
          // 无任何原生 API（iPhone Safari）：直接回退
          enterWebFullscreen();
        }
        // 原生成功时无事可做；同时监听一次 error 兜底（部分浏览器用事件报错）
        document.addEventListener(
          "fullscreenerror",
          () => enterWebFullscreen(),
          { once: true }
        );
      } catch {
        enterWebFullscreen();
      }
    };

    tryNative();
  };

  container.addEventListener("click", onFullClickCapture, true);
  return () => container.removeEventListener("click", onFullClickCapture, true);
}
