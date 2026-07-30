import { useState, useEffect } from "react";
import { VideoIcon } from "./icons";
import { logInfo, logWarn, logError } from "../utils/logger";
import { resolveCoverSrc, cacheCover, getCachedCover, coverURL } from "../utils/cover";

// 海报/封面组件：图片加载失败时回退到占位图标，而不是留下灰色空框。
// phClass 用于在不同布局中指定占位元素的样式类。
//
// 封面选路（按 CDN 主机记忆）：
//   不同豆瓣图床行为不同——img1/2/3 浏览器直连会被 ETP/OpaqueResponseBlocking
//   拦截（必须走同源代理）；img9 等服务端代理会被风控拦截（直连反而能成）。
//   因此默认先走代理（可绕过浏览器跨站拦截），某主机代理失败时回退直连，
//   并把"该主机用哪种方式能成"记到 hostPref，后续同类封面直接走对的路，
//   消除每次都先 404 再回退的闪烁与控制台报错。
//   预置已知主机（实测确认）：img9 走代理必被风控 404，直连必成——首图即直连，零 404。
const hostPref = new Map(); // host -> 'proxy' | 'direct'
hostPref.set("img9.doubanio.com", "direct");

function decodeOriginal(src) {
  // src 是 /api/proxy/image?url=<encoded> 时，解出原始地址
  try {
    const u = new URL(src, window.location.origin);
    const q = u.searchParams.get("url");
    if (q) return q;
  } catch {
    /* ignore */
  }
  return src;
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export default function Cover({ src, title, phClass = "no-cover", className = "" }) {
  const [failed, setFailed] = useState(false);
  const [fellBack, setFellBack] = useState(false); // 已做过一次选路回退，避免双向回退死循环
  const [prevSrc, setPrevSrc] = useState(src);

  // src 变化时同步重置回退/失败状态（React 官方“调整状态”写法，
  // 直接在本轮渲染丢弃并重渲染，避免下一帧用错路径）。
  if (prevSrc !== src) {
    setPrevSrc(src);
    setFellBack(false);
    setFailed(false);
  }

  // 关键：在“渲染阶段”同步解析首图路径，而不是用 useEffect 二次修正。
  // 否则初始 state 是 src(代理URL)+mode=proxy，<img> 首帧就发出代理请求，
  // 等 effect 纠正成直连时，代理 404 已经打出去了（img9 预置直连时尤其明显）。
  const original = decodeOriginal(src);
  const host = hostOf(original);
  const pref = host ? hostPref.get(host) : undefined;
  const baseProxy = pref !== "direct"; // 预置 img9→direct：首帧即直连，零 404 闪烁
  let mode = baseProxy ? "proxy" : "direct";
  if (fellBack) mode = mode === "proxy" ? "direct" : "proxy"; // 回退时翻转路径
  const realSrc = mode === "proxy" ? resolveCoverSrc(original, true) : original;

  if (!src) {
    logWarn("[Cover] 收到空封面地址（数据本身无 cover 字段）:", { title });
  }

  if (!src || failed) {
    return (
      <div className={`${phClass} ${className}`.trim()}>
        <VideoIcon size={28} color="var(--text3)" strokeWidth={1.5} />
      </div>
    );
  }

  const handleLoad = (e) => {
    const img = e.target;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (host) hostPref.set(host, mode); // 记住该主机成功用的方式
    // 首次成功加载后，把解码图存成 dataURL 进内存缓存（仅同源代理路径可读字节），
    // 之后切 Tab 回来复用，不再走网络。
    if (mode === "proxy" && !getCachedCover(original)) {
      try {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        c.getContext("2d").drawImage(img, 0, 0);
        cacheCover(original, c.toDataURL());
      } catch {
        /* 跨域污染等异常忽略，交由浏览器缓存兜底 */
      }
    }
    if (!w || !h) {
      logWarn("[Cover] 图片加载成功但尺寸为 0（疑似空图/占位）:", {
        title,
        src: realSrc,
        viaProxy: mode === "proxy",
        w,
        h,
      });
    } else {
      logInfo("[Cover][OK] 图片加载成功:", {
        title,
        src: realSrc,
        viaProxy: mode === "proxy",
        w,
        h,
      });
    }
  };

  const handleError = () => {
    // 只做一次选路回退（代理⇄直连各试一次），避免双向回退死循环；
    // 记偏好并翻转 mode，下次渲染自动走对路；两次都失败则放弃显示占位图标。
    if (!fellBack) {
      setFellBack(true);
      if (host) hostPref.set(host, mode === "proxy" ? "direct" : "proxy");
      return;
    }
    logError("[Cover][FAIL] 图片最终加载失败（无封面）:", {
      title,
      src: realSrc,
      viaProxy: mode === "proxy",
    });
    setFailed(true);
  };

  return (
    <img
      src={realSrc}
      className={className}
      loading="lazy"
      alt={title || ""}
      onLoad={handleLoad}
      onError={handleError}
    />
  );
}
