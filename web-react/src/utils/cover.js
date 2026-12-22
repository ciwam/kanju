// 封面地址处理：所有 HTTP 封面统一走同源代理 /api/proxy/image。
// 原因：浏览器（尤其 Firefox 的 ETP/追踪防护）会把跨站的 doubanio.com
// 图片当作追踪资源，以 OpaqueResponseBlocking / NS_BINDING_ABORTED 拦截，
// 直连在客户端根本加载不出来；而同源代理请求不会被内容拦截器拦，稳定可用。
// 代理侧已加固：上游返回非 200 或非 image/* 时返回 404，杜绝把 HTML 挑战页
// 当图片渲染（灰屏）。这里统一收敛，避免各处重复拼接代理地址。

const DOUBAN_HOSTS = ["douban.com", "doubanio.com"];

export function isDoubanURL(url) {
  if (!url || !url.startsWith("http")) return false;
  try {
    const host = new URL(url).hostname;
    return DOUBAN_HOSTS.some((h) => host === h || host.endsWith("." + h));
  } catch {
    return false;
  }
}

export function coverURL(url) {
  if (!url) return "";
  if (url.startsWith("http")) {
    return `/api/proxy/image?url=${encodeURIComponent(url)}`;
  }
  return url;
}

// 客户端图片内存缓存：第一次正常下载后，把解码后的图存成 dataURL，
// 之后（切 Tab 回来 / 组件重挂载）直接复用，零网络请求。
// 对同源代理路径（img1/2/3）有效；跨站的 img9 直连因 canvas 跨域污染无法读字节，
// 只能依赖浏览器自身 HTTP 缓存（生产环境足够，dev 关掉 Disable cache 即可）。
const coverCache = new Map(); // original(douban URL) -> 可用 src (dataURL 或原始直连地址)
// 上限：dataURL 是完整图片字节（base64，单张几十~几百 KB），无限缓存
// 在移动端长会话（首页无限滚动翻页）下内存持续增长直至崩溃。
// 淘汰用 LRU：每次命中把 key 移到末尾，超限时淘汰最旧。
const COVER_CACHE_MAX = 200;

export function getCachedCover(original) {
  if (!coverCache.has(original)) return undefined;
  // LRU touch：删除再插入，把该 key 移到插入顺序末尾
  const v = coverCache.get(original);
  coverCache.delete(original);
  coverCache.set(original, v);
  return v;
}

export function cacheCover(original, dataURL) {
  if (!original) return;
  if (coverCache.has(original)) coverCache.delete(original);
  coverCache.set(original, dataURL);
  while (coverCache.size > COVER_CACHE_MAX) {
    const oldest = coverCache.keys().next().value;
    coverCache.delete(oldest);
  }
}

// 解析实际要用的 src：命中缓存直接返回 dataURL（零网络），否则走代理/直连网络地址。
export function resolveCoverSrc(original, useProxy) {
  const cached = coverCache.get(original);
  if (cached) return cached;
  return useProxy ? coverURL(original) : original;
}

