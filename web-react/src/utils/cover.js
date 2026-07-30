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
  if (url.startsWith("http")) return `/api/proxy/image?url=${encodeURIComponent(url)}`;
  return url;
}

