import { useState, useEffect, useRef } from "react";
import { VideoIcon } from "./icons";
import { logInfo, logWarn, logError } from "../utils/logger";
import { resolveCoverSrc, cacheCover, getCachedCover } from "../utils/cover";

// 海报/封面组件：
//  - 加载完成前显示骨架屏(shimmer)，加载完成后「淡入 + 轻微缩放」平滑过渡（250ms ease-out）；
//  - 通过 IntersectionObserver 实现「视口外延迟加载 + 首屏优先」，并对并发请求做上限 + 防抖，
//    避免快速滚动时瞬间打满连接；
//  - 已加载的图走内存缓存(coverCache)零网络复用（切 Tab / 重挂载直接命中 dataURL）。
//
// 封面选路（按 CDN 主机记忆，沿用既有逻辑）：
//   不同豆瓣图床行为不同——img1/2/3 浏览器直连会被 ETP 拦截（必须走同源代理）；
//   img9 等服务端代理会被风控拦截（直连反而能成）。默认先走代理，某主机代理失败时
//   回退直连，并把"该主机用哪种方式能成"记到 hostPref，后续同类封面直接走对的路。

const hostPref = new Map(); // host -> 'proxy' | 'direct'
hostPref.set("img9.doubanio.com", "direct");

// 全局并发加载限额：快速滚动 / 一次性大量卡片时，限制同时在飞的封面请求数，
// 其余排队，加载完成一个放行一个，避免请求风暴造成主线程/网络卡顿。
const MAX_CONCURRENT_COVERS = 6;
let activeCoverLoads = 0;
const coverLoadWaiters = [];
function acquireCoverSlot() {
  if (activeCoverLoads < MAX_CONCURRENT_COVERS) {
    activeCoverLoads++;
    return Promise.resolve();
  }
  return new Promise((resolve) => coverLoadWaiters.push(resolve));
}
function releaseCoverSlot() {
  if (activeCoverLoads <= 0) return;
  activeCoverLoads--;
  if (coverLoadWaiters.length) {
    activeCoverLoads++;
    coverLoadWaiters.shift()();
  }
}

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

export default function Cover({ src, title, phClass = "no-cover", className = "", index = 0 }) {
  const [failed, setFailed] = useState(false);
  const [fellBack, setFellBack] = useState(false); // 已做过一次选路回退，避免双向回退死循环
  const [prevSrc, setPrevSrc] = useState(src);
  const [shouldLoad, setShouldLoad] = useState(false); // 是否进入加载阶段（视口内 + 防抖通过）
  const [loaded, setLoaded] = useState(false); // 图片是否已成功加载（用于触发淡入）
  const rootRef = useRef(null);
  const debounceRef = useRef(null);
  const slotHeldRef = useRef(false); // 是否已占用并发名额
  const mountedRef = useRef(false);

  // src 变化时同步重置回退/失败/动画状态（React 官方“调整状态”写法）
  if (prevSrc !== src) {
    setPrevSrc(src);
    setFellBack(false);
    setFailed(false);
    setLoaded(false);
    setShouldLoad(false);
  }

  // 关键：在“渲染阶段”同步解析首图路径，而不是用 useEffect 二次修正。
  const original = decodeOriginal(src);
  const host = hostOf(original);
  const pref = host ? hostPref.get(host) : undefined;
  const baseProxy = pref !== "direct"; // 预置 img9→direct：首帧即直连，零 404 闪烁
  let mode = baseProxy ? "proxy" : "direct";
  if (fellBack) mode = mode === "proxy" ? "direct" : "proxy"; // 回退时翻转路径
  const realSrc = mode === "proxy" ? resolveCoverSrc(original, true) : original;

  // 入场错峰延迟：前若干张依次延迟，之后封顶，避免靠后卡片延迟过大造成“慢半拍”
  const staggerDelay = Math.min(index, 8) * 60;

  // 视口懒加载 + 防抖 + 并发限额
  useEffect(() => {
    mountedRef.current = true;
    const el = rootRef.current;
    if (!el || !src || failed) return;
    // 命中内存缓存（dataURL）：首屏即直接加载，零网络、零延迟
    if (getCachedCover(original)) {
      setShouldLoad(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        const e0 = entries[0];
        if (e0.isIntersecting) {
          // 防抖：在视口内稳定停留 ~120ms 才发起，避免快速滚动“扫过”即触发请求
          debounceRef.current = setTimeout(() => {
            if (!mountedRef.current) return;
            acquireCoverSlot().then(() => {
              if (!mountedRef.current) {
                releaseCoverSlot();
                return;
              }
              slotHeldRef.current = true;
              setShouldLoad(true);
            });
          }, 120);
        } else if (debounceRef.current) {
          clearTimeout(debounceRef.current);
          debounceRef.current = null;
        }
      },
      { root: null, rootMargin: "300px 0px", threshold: 0.01 }
    );
    io.observe(el);
    return () => {
      mountedRef.current = false;
      io.disconnect();
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      if (slotHeldRef.current) {
        slotHeldRef.current = false;
        releaseCoverSlot();
      }
    };
  }, [src, failed, original]);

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
    if (slotHeldRef.current) {
      slotHeldRef.current = false;
      releaseCoverSlot();
    }
    setLoaded(true);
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
    // 先释放并发名额，再做选路回退（代理⇄直连各试一次），避免双向回退死循环；
    // 两次都失败则放弃显示占位图标。
    if (slotHeldRef.current) {
      slotHeldRef.current = false;
      releaseCoverSlot();
    }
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
    <div className="cover-fit" ref={rootRef}>
      {!loaded && <div className="cover-sk" aria-hidden="true" />}
      {shouldLoad && (
        <img
          src={realSrc}
          className={`cover-img ${loaded ? "is-loaded" : ""} ${className}`.trim()}
          loading="lazy"
          alt={title || ""}
          onLoad={handleLoad}
          onError={handleError}
          style={{ transitionDelay: `${staggerDelay}ms` }}
        />
      )}
    </div>
  );
}
