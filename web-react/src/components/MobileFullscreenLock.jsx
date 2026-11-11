import { useState, useEffect, useRef } from "react";
import { LockIcon, UnlockIcon } from "./icons";

/**
 * MobileFullscreenLock — 移动端全屏锁。
 *
 * 背景：DPlayer v1.27.1 没有锁屏功能（源码无 lock 实现）。移动端全屏观看
 * 时误触屏幕会唤出控制栏/进度条，需要真正的锁：锁定态下拦截播放器上的
 * 一切点击（唤控制栏、暂停、拖进度），仅保留解锁按钮可点。
 *
 * 行为：
 *   - 仅全屏时显示锁按钮（小屏才需要；桌面全屏不误触）；
 *   - 点击锁 → 锁定：控制栏立即隐藏，播放器覆盖透明拦截层，
 *     锁按钮缩小为半透明角标（每 3s 短暂高亮提示位置）；
 *   - 点击锁按钮 → 解锁，恢复一切交互。
 *
 * 挂载在 useDPlayer 的 dp 实例上工作；dp 为空（未初始化）时不渲染。
 */
export default function MobileFullscreenLock({ dpRef }) {
  const [fullscreen, setFullscreen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [hintVisible, setHintVisible] = useState(false);
  const hintTimerRef = useRef(null);

  // 跟踪全屏态：全屏元素可能是 .detail-dplayer（DPlayer container）。
  useEffect(() => {
    const onFsChange = () => {
      const el = document.fullscreenElement || document.webkitFullscreenElement;
      setFullscreen(!!el);
      if (!el) setLocked(false); // 退出全屏自动解锁
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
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

  if (!fullscreen) return null;

  return (
    <>
      {locked && (
        /* 透明拦截层：盖住整个全屏元素，吞掉一切点击/手势（含 DPlayer 的
           控制栏唤出）。zIndex 高于 DPlayer 内部所有层（控制器为 40 级）。 */
        <div
          className="mobile-fs-lock-shield"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 2147483000,
            background: "transparent",
          }}
        />
      )}
      {/* 锁按钮：fixed 定位保证在全屏元素之上（全屏元素是顶层 viewport，
          fixed 子元素若在其中有 viewport 行为差异，故挂在组件顶层）。 */}
      <button
        type="button"
        className={`mobile-fs-lock-btn${locked ? " locked" : ""}${hintVisible ? " hint" : ""}`}
        aria-label={locked ? "解锁屏幕" : "锁定屏幕"}
        onClick={(e) => {
          e.stopPropagation();
          setLocked((v) => !v);
        }}
        style={{
          position: "fixed",
          left: 12,
          bottom: 64,
          zIndex: 2147483001,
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
    </>
  );
}
