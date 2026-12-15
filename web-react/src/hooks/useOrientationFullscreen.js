import { useEffect, useRef } from "react";
import { logInfo } from "../utils/logger";

/**
 * useOrientationFullscreen — 移动端横屏自动全屏。
 *
 * 背景：iPhone Safari 不支持非 video 元素的原生全屏（requestFullscreen
 * 落到 video.webkitEnterFullscreen 会交给系统播放器，我们自建的控制栏/
 * 手势/锁全部失效）。用户旋转手机到横屏时，内联播放器仍固定在页面
 * 16:9 容器里——「一直是竖屏」。
 *
 * 方案：手机横屏 + 正在播放 → 给 DPlayer 容器加 dplayer-fulled 类
 * （DPlayer 自带的 web 全屏：position:fixed 铺满视口）。竖屏或暂停时
 * 恢复。不依赖原生全屏 API，iOS/Android 均可用，全部自定义 UI 保持工作。
 *
 * 与原生全屏的互斥：若用户已进入原生全屏（Android 上可用），不叠加
 * CSS 全屏；原生全屏元素是 container 自身，布局已是全屏。
 *
 * @param {import("react").MutableRefObject<object|null>} dpRef DPlayer 实例
 */
export function useOrientationFullscreen(dpRef) {
  const appliedRef = useRef(false);

  useEffect(() => {
    // 仅窄屏设备（手机）启用；桌面旋转窗口无需此行为。
    // 判定用「较小边 ≤ 768」而非宽度——手机横屏时宽度必然 >768，
    // 若按宽度判定则横屏永远不会触发（实测复现的 bug）。
    const isPhone = () =>
      Math.min(window.innerWidth, window.innerHeight) <= 768 &&
      ("ontouchstart" in window || navigator.maxTouchPoints > 0);

    const videoPlaying = () => {
      const v = dpRef?.current?.video;
      return !!(v && !v.paused && !v.ended);
    };

    const apply = () => {
      const container = dpRef?.current?.container;
      if (!container) return;
      const landscape = window.innerWidth > window.innerHeight;
      const shouldFull = isPhone() && landscape && videoPlaying();

      if (shouldFull && !appliedRef.current) {
        // 原生全屏进行中则不叠加
        if (document.fullscreenElement || document.webkitFullscreenElement) return;
        container.classList.add("dplayer-fulled");
        document.body.classList.add("dplayer-web-fullscreen-fix");
        appliedRef.current = true;
        logInfo("[orientation-fs] 横屏 → CSS 全屏");
      } else if (!shouldFull && appliedRef.current) {
        container.classList.remove("dplayer-fulled");
        document.body.classList.remove("dplayer-web-fullscreen-fix");
        appliedRef.current = false;
        logInfo("[orientation-fs] 竖屏/暂停 → 恢复内联");
      }
    };

    // 方向变化（旋转）：orientationchange 后布局尺寸需等一帧才稳定，
    // 同时监听 resize 兜底（iOS Safari 旋转触发 resize 而非 orientationchange）
    const onOrientation = () => setTimeout(apply, 100);
    window.addEventListener("orientationchange", onOrientation);
    window.addEventListener("resize", apply);
    document.addEventListener("fullscreenchange", apply);
    document.addEventListener("webkitfullscreenchange", apply);

    // 播放/暂停也影响 shouldFull（暂停时回内联）
    const iv = setInterval(apply, 1000);

    apply();
    return () => {
      window.removeEventListener("orientationchange", onOrientation);
      window.removeEventListener("resize", apply);
      document.removeEventListener("fullscreenchange", apply);
      document.removeEventListener("webkitfullscreenchange", apply);
      clearInterval(iv);
      // 卸载兜底：无条件移除 body 锁滚动类。不能依赖 dpRef——播放页
      // 路由切换时组件卸载顺序里播放器实例的 cleanup 先执行（销毁并把
      // 实例引用置 null），此处再读 container 已是 null，类会残留在
      // body 上（position:fixed）→ 返回后页面顶部被 Header 遮住、
      // 滚动锁死。直接清 body 与标记即可，container 类随播放器销毁。
      document.body.classList.remove("dplayer-web-fullscreen-fix");
      appliedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
