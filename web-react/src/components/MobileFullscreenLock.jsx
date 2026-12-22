import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { LockIcon, UnlockIcon } from "./icons";

/**
 * MobileFullscreenLock — 移动端全屏锁。
 *
 * 背景：DPlayer v1.27.1 没有锁屏功能（源码无 lock 实现）。移动端全屏观看
 * 时误触屏幕会唤出控制栏/进度条，需要真正的锁：锁定态下拦截播放器上的
 * 一切点击（唤控制栏、暂停、拖进度），仅保留解锁按钮可点。
 *
 * 关键实现细节：原生全屏只渲染全屏元素及其后代，本组件在组件树里位于
 * 页面顶层（全屏元素之外），因此锁 UI 必须经 React Portal 挂进全屏元素
 * （document.fullscreenElement）内部，否则全屏中完全不可见、锁功能失效。
 *
 * 行为：
 *   - 仅全屏时显示锁按钮（挂在全屏元素内，右上角避开底部控制栏）；
 *   - 点击锁 → 锁定：控制栏立即隐藏，全屏内覆盖透明拦截层吞掉一切
 *     点击/手势，锁按钮转半透明角标并在锁定瞬间高亮 3s 提示位置；
 *   - 点击锁按钮 → 解锁，恢复一切交互；退出全屏自动解锁。
 */
export default function MobileFullscreenLock({ dpRef }) {
  const [fullscreenEl, setFullscreenEl] = useState(null);
  const [locked, setLocked] = useState(false);
  const [hintVisible, setHintVisible] = useState(false);
  const hintTimerRef = useRef(null);

  // 跟踪全屏态并记录全屏元素（portal 挂载目标）。
  // 两种全屏形态都要识别：
  //   1. 原生全屏：document.fullscreenElement（Android/桌面）；
  //   2. CSS web 全屏：容器带 dplayer-fulled（iPhone Safari 走这条，
  //      fullscreenElement 恒为 null——原生全屏 API 对容器不可用）。
  // 若只查 fullscreenElement，iPhone 上锁 UI 完全不渲染（功能缺失）。
  useEffect(() => {
    const onFsChange = () => {
      const el =
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        (dpRef?.current?.container?.classList.contains("dplayer-fulled")
          ? dpRef.current.container
          : null);
      setFullscreenEl(el || null);
      if (!el) setLocked(false); // 退出全屏自动解锁
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    // CSS 全屏不走 fullscreenchange，轮询兜底捕捉类切换
    const iv = setInterval(onFsChange, 500);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
      clearInterval(iv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 锁定态下保持控制栏隐藏：DPlayer 可能因内部逻辑重新显示，周期压制。
  useEffect(() => {
    if (!locked) return;
    const iv = setInterval(() => {
      const dp = dpRef?.current;
      if (dp?.container) {
        dp.container.classList.add("dplayer-hide-controller");
      }
    }, 500);
    // 立即隐藏一次
    const dpAtLock = dpRef?.current;
    if (dpAtLock?.container) dpAtLock.container.classList.add("dplayer-hide-controller");
    return () => {
      clearInterval(iv);
      // 解锁时若视频在暂停态，恢复控制栏显示以便操作
      const dp = dpRef?.current;
      const v = dp?.video;
      if (v && v.paused && dp?.container) {
        dp.container.classList.remove("dplayer-hide-controller");
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  // 锁定后短暂高亮锁按钮位置，提示用户去哪解锁
  useEffect(() => {
    if (!locked) return;
    setHintVisible(true);
    hintTimerRef.current = setTimeout(() => setHintVisible(false), 3000);
    return () => {
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
      setHintVisible(false);
    };
  }, [locked]);

  if (!fullscreenEl) return null;

  // Portal 进全屏元素：原生全屏只渲染该子树，锁 UI 必须在其内才可见。
  // 层级用全屏元素内部相对值：DPlayer 控制器约 z-index 40 级，拦截层取
  // 99990/99991 足够覆盖且不与页面其它 fixed 层冲突（它们在全屏外不可见）。
  const shield = locked ? (
    <div
      className="mobile-fs-lock-shield"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 99990,
        background: "transparent",
      }}
    />
  ) : null;

  const lockBtn = (
    <button
      type="button"
      className={`mobile-fs-lock-btn${locked ? " locked" : ""}${hintVisible ? " hint" : ""}`}
      aria-label={locked ? "解锁屏幕" : "锁定屏幕"}
      onClick={(e) => {
        e.stopPropagation();
        setLocked((v) => !v);
      }}
      style={{
        position: "absolute",
        top: 12,
        right: 12,
        zIndex: 99991,
        width: 40,
        height: 40,
        borderRadius: "50%",
        border: "none",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: locked ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.5)",
        color: "#fff",
        opacity: locked && !hintVisible ? 0.25 : 1,
        transition: "opacity 0.3s ease, background 0.3s ease",
      }}
    >
      {locked ? <LockIcon size={20} /> : <UnlockIcon size={20} />}
    </button>
  );

  return createPortal(
    <>
      {shield}
      {lockBtn}
    </>,
    fullscreenEl
  );
}
