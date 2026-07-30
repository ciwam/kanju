import { useState, useEffect } from "react";
import { VideoIcon } from "./icons";
import { logInfo, logWarn, logError } from "../utils/logger";

// 海报/封面组件：图片加载失败时回退到占位图标，而不是留下灰色空框。
// phClass 用于在不同布局中指定占位元素的样式类。
//
// 封面选路（按 CDN 主机记忆）：
//   不同豆瓣图床行为不同——img1/2/3 浏览器直连会被 ETP/OpaqueResponseBlocking
//   拦截（必须走同源代理）；img9 等服务端代理会被风控拦截（直连反而能成）。
//   因此默认先走代理（可绕过浏览器跨站拦截），某主机代理失败时回退直连，
//   并把"该主机用哪种方式能成"记到 hostPref，后续同类封面直接走对的路，
//   消除每次都先 404 再回退的闪烁与控制台报错。
const hostPref = new Map(); // host -> 'proxy' | 'direct'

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

export default function Cover({ src, title, phClass = "no-cover" }) {
  const [failed, setFailed] = useState(false);
  const [realSrc, setRealSrc] = useState(src);
  const [mode, setMode] = useState("proxy"); // 'proxy' | 'direct'

  useEffect(() => {
    setFailed(false);
    const original = decodeOriginal(src);
    const host = hostOf(original);
    const pref = host ? hostPref.get(host) : undefined;
    const useProxy = pref !== "direct";
    setMode(useProxy ? "proxy" : "direct");
    setRealSrc(useProxy ? src : original);
    if (!src) {
      logWarn("[Cover] 收到空封面地址（数据本身无 cover 字段）:", { title });
    }
  }, [src, title]);

  if (!src || failed) {
    return (
      <div className={phClass}>
        <VideoIcon size={28} color="var(--text3)" strokeWidth={1.5} />
      </div>
    );
  }

  const original = decodeOriginal(realSrc);

  const handleLoad = (e) => {
    const img = e.target;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const host = hostOf(original);
    if (host) hostPref.set(host, mode); // 记住该主机成功用的方式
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
    if (mode === "proxy") {
      // 代理被服务端风控拦截 → 回退浏览器直连
      logWarn("[Cover] 代理图片加载失败，回退直连:", {
        title,
        src: original,
      });
      setMode("direct");
      setRealSrc(original);
      return;
    }
    // 直连也失败 → 最终无封面
    logError("[Cover][FAIL] 图片最终加载失败（无封面）:", {
      title,
      src: realSrc,
      viaProxy: false,
    });
    setFailed(true);
  };

  return (
    <img
      src={realSrc}
      loading="lazy"
      alt={title || ""}
      onLoad={handleLoad}
      onError={handleError}
    />
  );
}
