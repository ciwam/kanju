import { useState, useEffect, useRef, useCallback, memo } from "react";
import { VideoIcon } from "./icons";
import { logError } from "../utils/logger";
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
// 上限不宜过小——快速深滚时一屏可能有数十个封面在视口内，过小会被离屏（已扫过）
// 卡片占满名额、视口底部卡片反而拿不到名额。10 在「限流」与「深滚不饿死」间折中。
const MAX_CONCURRENT_COVERS = 10;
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

function Cover({ src, title, phClass = "no-cover", className = "", index = 0 }) {
  const [failed, setFailed] = useState(false);
  const [fellBack, setFellBack] = useState(false); // 已做过一次选路回退，避免双向回退死循环
  const [attempt, setAttempt] = useState(0); // 重试计数：最多 2 次回退（共 3 次尝试）后放弃
  const [fallbackSrc, setFallbackSrc] = useState(""); // 豆瓣源彻底失败时，回退到的备用站源海报（原始地址）
  const [prevSrc, setPrevSrc] = useState(src);
  const [shouldLoad, setShouldLoad] = useState(false); // 是否进入加载阶段（视口内 + 防抖通过）
  const [loaded, setLoaded] = useState(false); // 图片是否已成功加载（用于触发淡入）
  const loadedRef = useRef(false); // loaded 的 ref 镜像，供 IntersectionObserver 回调（不进依赖）读取最新值
  const rootRef = useRef(null);
  const debounceRef = useRef(null);
  const slotHeldRef = useRef(false); // 是否已占用并发名额
  const mountedRef = useRef(false);

  // src 变化时同步重置回退/失败/动画状态（React 官方“调整状态”写法）
  if (prevSrc !== src) {
    setPrevSrc(src);
    setFellBack(false);
    setFailed(false);
    setAttempt(0);
    setFallbackSrc("");
    setLoaded(false);
    loadedRef.current = false;
    setShouldLoad(false);
  }

  // 关键：在“渲染阶段”同步解析首图路径，而不是用 useEffect 二次修正。
  // 若已回退到备用站源海报，则用 fallbackSrc 作为实际地址（复用既有代理/缓存/淡入逻辑）。
  const effectiveSrc = fallbackSrc || src;
  const original = decodeOriginal(effectiveSrc);
  const isFallback = !!fallbackSrc;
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
    // 命中内存缓存（dataURL）：首屏即直接加载，零网络、零延迟（不走并发限额）
    if (getCachedCover(original)) {
      setShouldLoad(true);
      return;
    }
    // 与 Home 哨兵保持一致：若 .main 自身是真正的滚动容器则以其为 root，否则回退视口。
    // 否则 Cover 用 window、Home 用 .main 会造成「进入 .main 视口却未触发加载」的错位。
    const rootEl = document.querySelector(".main");
    const io = new IntersectionObserver(
      (entries) => {
        const e0 = entries[0];
        if (e0.isIntersecting) {
          // 进入预加载区：短防抖后发起加载，避免快速滚动“扫过”即触发
          debounceRef.current = setTimeout(() => {
            if (!mountedRef.current || loadedRef.current) return;
            acquireCoverSlot().then(() => {
              if (!mountedRef.current || loadedRef.current) {
                releaseCoverSlot();
                return;
              }
              slotHeldRef.current = true;
              setShouldLoad(true);
            });
          }, 120);
        } else {
          // 离开预加载区且尚未加载完成：立刻释放并发名额并取消待加载，
          // 把名额让给真正在视口内的卡片。否则快速滚动时名额会被“扫过”的离屏卡片占住
          // （原生 lazy 会一直挂起其加载），导致底部卡片永远拿不到名额而空白。
          if (debounceRef.current) {
            clearTimeout(debounceRef.current);
            debounceRef.current = null;
          }
          if (slotHeldRef.current && !loadedRef.current) {
            slotHeldRef.current = false;
            releaseCoverSlot();
            setShouldLoad(false);
          }
        }
      },
      {
        root: rootEl && rootEl.scrollHeight > rootEl.clientHeight ? rootEl : null,
        rootMargin: "600px 0px", // 提前预加载，快速滚动到底部时无需等待
        threshold: 0,
      }
    );
    io.observe(el);
    return () => {
      mountedRef.current = false;
      io.disconnect();
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      if (slotHeldRef.current && !loadedRef.current) {
        slotHeldRef.current = false;
        releaseCoverSlot();
      }
    };
  }, [src, failed, original]);

  // 豆瓣海报被全主机风控（img1..img9 全部挑战页/418）无法救回时，回退到已配置的
  // MacCMS 资源站按片名检索替代海报。后端 /api/poster 返回原始海报地址，这里复用既有
  // 代理/缓存/淡入逻辑（fallbackSrc → 经 /api/proxy/image 同源代理）。
  const fetchFallbackPoster = useCallback(async (t) => {
    try {
      const r = await fetch(`/api/poster?title=${encodeURIComponent(t)}`);
      if (!r.ok) {
        setFailed(true);
        return;
      }
      const data = await r.json();
      const poster = data && data.poster;
      if (!poster) {
        setFailed(true);
        return;
      }
      setFallbackSrc(poster);
      setAttempt(0);
      setFellBack(false);
      setLoaded(false);
      setFailed(false);
    } catch (e) {
      logError("[Cover] 备用站源海报检索失败:", t, e);
      setFailed(true);
    }
  }, []);

  if (!src || failed) {
    return (
      <div className={`${phClass} no-cover-failed ${className}`.trim()}>
        <VideoIcon size={26} color="var(--text3)" strokeWidth={1.5} />
        {title && <span className="no-cover-title">{title}</span>}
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
    loadedRef.current = true;
    setLoaded(true);
    // 0 宽高说明拿到了空图/占位图，属异常，记录以便排查。
    if (!w || !h) {
      logError("[Cover] 图片加载成功但尺寸为 0（疑似空图）:", title, realSrc);
    }
  };

  const handleError = () => {
    // 先释放并发名额，再做选路回退（代理⇄直连轮换尝试）。
    // 豆瓣图床偶发风控（200+HTML 挑战页 / 418），同一个 URL 在多次尝试间可能恢复，
    // 故最多做 2 次回退（共 3 次尝试）后再放弃，避免无限循环也尽量挽回可加载的封面。
    if (slotHeldRef.current) {
      slotHeldRef.current = false;
      releaseCoverSlot();
    }
    // 豆瓣源未穷尽（含代理⇄直连轮换的 3 次尝试）且当前并非备用源 → 继续轮换尝试
    if (attempt < 2 && !isFallback) {
      setAttempt(attempt + 1);
      setFellBack(!fellBack);
      if (host) hostPref.set(host, mode === "proxy" ? "direct" : "proxy");
      return;
    }
    // 豆瓣源彻底失败、尚未尝试备用站源、且能拿到片名 → 回退到 MacCMS 资源站按片名检索海报
    if (!isFallback && title) {
      fetchFallbackPoster(title);
      return;
    }
    // 两者都失败（或没有片名可检索）→ 放弃，渲染占位标题
    logError("[Cover] 图片最终加载失败（无封面）:", title, isFallback ? "(备用源)" : "(豆瓣源)", realSrc);
    setFailed(true);
  };

  return (
    <div className="cover-fit" ref={rootRef}>
      {/* 骨架屏仅在「进入视口附近、已开始加载」后显示；未进入视口的卡片不渲染骨架，
          避免几百张卡片同时跑无限 shimmer 动画造成滚动时持续合成开销 */}
      {shouldLoad && !loaded && <div className="cover-sk" aria-hidden="true" />}
      {shouldLoad && (
        <img
          src={realSrc}
          className={`cover-img ${loaded ? "is-loaded" : ""} ${className}`.trim()}
          alt={title || ""}
          onLoad={handleLoad}
          onError={handleError}
          style={{ transitionDelay: `${staggerDelay}ms` }}
        />
      )}
    </div>
  );
}

export default memo(Cover);
