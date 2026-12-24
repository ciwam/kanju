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

    // 已在 CSS web 全屏中：本按钮切换为退出。
    // 吞掉事件（不还原 DPlayer 的 web toggle：其 cancel 分支同样只是移除
    // 这两个类，行为等价；直接处理可避免依赖 DPlayer 内部实现）。
    if (dp.container.classList.contains("dplayer-fulled")) {
      e.stopPropagation();
      dp.container.classList.remove("dplayer-fulled");
      document.body.classList.remove("dplayer-web-fullscreen-fix");
      // 派发手动退出事件：useOrientationFullscreen 据此结束「用户手动
      // 全屏」状态并冷却（横屏轮询不得替用户管理手动全屏，也防 1s 内
      // 被自动拉回全屏）。
      document.dispatchEvent(new CustomEvent("webfullscreen_manual_exit"));
      return;
    }

    // 已在【原生全屏】中：本按钮的职责是退出——把点击**原样放行**给
    // DPlayer 的原生 toggle（它的 cancel 分支会调用 document.exitFullscreen）。
    // 关键：放行 = 【不能 stopPropagation】。本监听挂在 container 捕获层，
    // 一旦吞掉事件，绑在全屏按钮上的 DPlayer 监听永远收不到点击——
    // 原修复（c181c9f）把放行判定写在 stopPropagation 之后，事件已被吞，
    // 「交还 DPlayer 退出」的意图未兑现：原生全屏后按钮完全失效（桌面
    // 只能靠 Escape、Android 只能靠系统返回退出）。判定必须前置于吞事件。
    if (document.fullscreenElement || document.webkitFullscreenElement) return;

    e.stopPropagation();
    const dpEl = dp.container;

    const enterWebFullscreen = () => {
      dpEl.classList.add("dplayer-fulled");
      document.body.classList.add("dplayer-web-fullscreen-fix");
      // 派发手动进入事件：useOrientationFullscreen 标记 manualCssRef，
      // 横竖屏轮询不再替用户进入/退出全屏（全屏状态归用户控制）。
      document.dispatchEvent(new CustomEvent("webfullscreen_manual_enter"));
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
          // error 兜底监听挂在模块级 once 队列：同一时间仅一个，点击
          // 时不累积（此前每次点击 addEventListener once 会堆积）。
          const onError = () => enterWebFullscreen();
          document.addEventListener("fullscreenerror", onError, { once: true });
          // 若 1s 内既未成功也未失败（罕见），清掉兜底监听防堆积
          setTimeout(() => document.removeEventListener("fullscreenerror", onError), 1000);
        } else if (p === null) {
          // 无任何原生 API（iPhone Safari）：直接回退
          enterWebFullscreen();
        }
      } catch {
        enterWebFullscreen();
      }
    };

    tryNative();
  };

  container.addEventListener("click", onFullClickCapture, true);
  return () => container.removeEventListener("click", onFullClickCapture, true);
}
