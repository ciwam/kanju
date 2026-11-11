import { logWarn } from "./logger";

/**
 * installMobileTapGesture — 移动端统一的播放器点击手势。
 *
 * 背景：DPlayer 移动端的手势不统一且不可配置——
 *   - 画面中央底部有一个 50x50 的透明按钮（dplayer-mobile-play），
 *     点中即播放/暂停切换（竖屏握持时拇指恰好落在该区域，表现为
 *     「单击一下就暂停」）；
 *   - 画面其余区域点击是控制栏显隐 toggle。
 * 两者无配置可改（preventClickToggle 只在桌面分支生效）。
 *
 * 本模块在容器捕获阶段接管移动端的点击：
 *   - 双击（300ms 内两击）画面任意位置 → 播放/暂停切换；
 *   - 单击 → **语义化显示控制栏**（show 而非 toggle）：
 *     点击画面 = 「我想操作」，控制栏隐藏时立即显示（无延迟），
 *     已显示时保持显示。隐藏控制栏交给 DPlayer 的自动隐藏/其它操作，
 *     不由单击承担——避免 toggle 语义在状态不明时把刚显示的控制栏
 *     又立即隐藏（「显示出来立马缩回」）。
 *
 * 捕获阶段 stopPropagation 依 DOM 规范终止事件流，DPlayer 绑在目标
 * 元素上的监听不会执行。桌面端不受影响。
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
  let lastTapX = 0;
  let lastTapY = 0;
  let singleTapTimer = null;

  // 双击后短暂忽略后续单击（双击切换了播放状态，紧随的第三次点击
  // 常是无意的，不应再触发显示/切换）
  let suppressUntil = 0;

  const onContainerClickCapture = (e) => {
    const dp = getDp();
    if (!dp?.template) return;

    // 【接管范围白名单】只接管「画面区域」的点击：
    //   - videoWrap：视频画面
    //   - controllerMask：控制栏底部的渐变遮罩（控制栏隐藏时覆盖底部）
    //   - mobilePlayButton：画面中底部的透明播放按钮
    // 其余一切（控制栏本体、设置面板、锁 UI、菜单等浮层）全部放行，
    // 保持各自原生行为——黑名单式排除（只排除 controller）会误拦
    // DPlayer 的浮层（设置面板点击失效、面板遮罩关不掉），也会拦掉
    // 同在 container 内的全屏锁按钮/拦截层（锁失效、锁定态双击穿透）。
    const t = e.target;
    const tpl = dp.template;
    const inVideoArea =
      (tpl.videoWrap && tpl.videoWrap.contains(t)) ||
      (tpl.controllerMask && tpl.controllerMask.contains(t)) ||
      (tpl.mobilePlayButton && tpl.mobilePlayButton.contains(t));
    if (!inVideoArea) return;

    // 阻断 DPlayer 对画面区域的原生单击绑定（mobilePlayButton 的播放
    // 切换、videoWrap/controllerMask 的控制栏 toggle）
    e.stopPropagation();

    const now = Date.now();
    const x = e.clientX || 0;
    const y = e.clientY || 0;
    const nearLastTap =
      Math.abs(x - lastTapX) < 60 && Math.abs(y - lastTapY) < 60;
    const isDoubleTap = now - lastTapAt < 300 && nearLastTap;

    if (isDoubleTap) {
      // 双击：切换播放/暂停
      clearTimeout(singleTapTimer);
      singleTapTimer = null;
      lastTapAt = 0;
      suppressUntil = now + 400;
      try {
        dp.toggle();
      } catch (err) {
        logWarn("[gesture] 双击切换播放失败:", err);
      }
      return;
    }

    // 未构成双击：此次按单击处理（延迟确认是否双击）
    lastTapAt = now;
    lastTapX = x;
    lastTapY = y;
    clearTimeout(singleTapTimer);
    singleTapTimer = setTimeout(() => {
      singleTapTimer = null;
      if (Date.now() < suppressUntil) return;
      // 单击：语义化显示控制栏（隐藏时立即显示；已显示时保持并重置
      // 自动隐藏计时）。绝不 hide——隐藏不是单击的职责。
      try {
        dp.controller?.show();
        if (typeof dp.controller?.setAutoHide === "function") {
          dp.controller.setAutoHide();
        }
      } catch (err) {
        logWarn("[gesture] 控制栏显示失败:", err);
      }
    }, 300);
  };

  container.addEventListener("click", onContainerClickCapture, true);
  return () => {
    if (singleTapTimer) clearTimeout(singleTapTimer);
    container.removeEventListener("click", onContainerClickCapture, true);
  };
}
