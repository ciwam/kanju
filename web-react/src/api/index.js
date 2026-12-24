import { logError } from "../utils/logger";

const API_BASE = "/api";

export class ServerError extends Error {
  constructor(message = "服务器连接失败") {
    super(message);
    this.name = "ServerError";
  }
}

let onErrorCallback = null;

export function setOnErrorCallback(callback) {
  onErrorCallback = callback;
}

function notifyError() {
  if (onErrorCallback) onErrorCallback();
}

let onUnauthorizedCallback = null;

export function setOnUnauthorizedCallback(callback) {
  onUnauthorizedCallback = callback;
}

function notifyUnauthorized() {
  if (onUnauthorizedCallback) onUnauthorizedCallback();
}

async function request(url, options = {}) {
  const { signal, silent = false, ...fetchOptions } = options;
  // 鉴权由后端 httpOnly Cookie (kanju_token) 自动携带，前端不存 token，
  // 避免 token 落入 localStorage / 暴露给 XSS。
  const headers = { "Content-Type": "application/json" };
  let resp;
  try {
    resp = await fetch(`${API_BASE}${url}`, {
      headers,
      signal,
      ...fetchOptions,
    });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    logError(`[API] ← ${url} 请求失败:`, e);
    // silent：波动型调用（豆瓣榜单/搜索、站源列表等已有本地空态兜底）
    // 失败时不触发全局横幅，避免一次上游超时打扰整个页面。
    if (!silent) notifyError();
    throw new ServerError("无法连接到服务器，请检查后端服务是否启动");
  }

  if (!resp.ok) {
    logError(`[API] ← ${url} HTTP ${resp.status}`);
    if (resp.status === 401) {
      // 鉴权失效（未登录或登录过期）：交由全局处理（清除登录态 + 跳登录页）
      notifyUnauthorized();
    } else if (!silent) {
      notifyError();
    }
    throw new ServerError(`服务器错误: ${resp.status}`);
  }

  try {
    return await resp.json();
  } catch {
    logError(`[API] ← ${url} 响应解析失败`);
    if (!silent) notifyError();
    throw new ServerError("服务器响应格式错误");
  }
}

export const api = {
  // Douban keyword search: returns one card per unique film (deduplicated),
  // matching the homepage grid so results navigate to /subject/:id.
  searchDouban(keyword, signal) {
    return request(`/douban?q=${encodeURIComponent(keyword)}`, { signal, silent: true });
  },

  getDetail(url, sourceName = "", title = "", signal) {
    return request("/detail", {
      method: "POST",
      body: JSON.stringify({ url, sourceName, title }),
      signal,
    });
  },

  getPlayUrl(url, signal) {
    return request("/play", {
      method: "POST",
      body: JSON.stringify({ url }),
      signal,
    });
  },

  getSources(signal) {
    return request("/sources", { signal, silent: true });
  },

  saveSource(source, signal) {
    return request("/sources", {
      method: "POST",
      body: JSON.stringify(source),
      signal,
    });
  },

  deleteSource(baseUrl, signal) {
    return request("/sources/delete", {
      method: "POST",
      body: JSON.stringify({ baseUrl }),
      signal,
    });
  },

  toggleSource(baseUrl, signal) {
    return request("/sources/toggle", {
      method: "POST",
      body: JSON.stringify({ baseUrl }),
      signal,
    });
  },

  batchSaveSources(sources, signal) {
    return request("/sources/batch", {
      method: "POST",
      body: JSON.stringify(sources),
      signal,
    });
  },

  checkSourceUpdate(baseUrl, signal) {
    const body = baseUrl ? { baseUrl } : {};
    return request("/sources/check-update", {
      method: "POST",
      body: JSON.stringify(body),
      signal,
    });
  },

  applySourceUpdate(baseUrl, remoteConfig, signal) {
    return request("/sources/apply-update", {
      method: "POST",
      body: JSON.stringify({ baseUrl, remoteConfig }),
      signal,
    });
  },

  switchToBackup(baseUrl, signal) {
    return request("/sources/switch-backup", {
      method: "POST",
      body: JSON.stringify({ baseUrl }),
      signal,
    });
  },

  getHistory(signal) {
    return request("/history", { signal });
  },

  saveHistory(data, signal) {
    return request("/history", {
      method: "POST",
      body: JSON.stringify(data),
      signal,
    });
  },

  // pagehide/beforeunload 场景：普通 fetch 随页面卸载被取消。keepalive
  // 让请求脱离页面生命周期存活，移动端关标签页也能保住最后一次进度。
  saveHistoryRaw(data) {
    return fetch(`${API_BASE}/history`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      keepalive: true,
    }).then((r) => {
      if (!r.ok) throw new ServerError();
      return r.json();
    });
  },

  getFavorites(signal) {
    return request("/favorites", { signal });
  },

  saveFavorite(data, signal) {
    return request("/favorites", {
      method: "POST",
      body: JSON.stringify(data),
      signal,
    });
  },

  removeFavorite(detailUrl, signal) {
    return request("/favorites/delete", {
      method: "POST",
      body: JSON.stringify({ detailUrl }),
      signal,
    });
  },

  getLiveChannels(group, signal) {
    const query = group ? `?group=${encodeURIComponent(group)}` : "";
    return request(`/live${query}`, { signal });
  },

  getDouban(type, tag, limit = 20, start = 0, sort = "", signal) {
    let url = `/douban?type=${type}&tag=${encodeURIComponent(tag)}&limit=${limit}&start=${start}`;
    if (sort) url += `&sort=${encodeURIComponent(sort)}`;
    return request(url, { signal, silent: true });
  },

  getDoubanSubject(id, cover = "", signal) {
    let url = `/douban/subject?id=${id}`;
    if (cover) url += `&cover=${encodeURIComponent(cover)}`;
    return request(url, { signal, silent: true });
  },

  login(username, password) {
    return request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  },

  register(username, password) {
    return request("/auth/register", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  },

  logout() {
    return request("/auth/logout", { method: "POST" });
  },

  // 修改当前登录用户密码。成功后服务端轮换 token 并重写 cookie。
  changePassword(oldPassword, newPassword) {
    return request("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ oldPassword, newPassword }),
    });
  },

  getMe() {
    return request("/auth/me");
  },

  adminGetUsers() {
    return request("/admin/users");
  },

  adminGetHistory(userId) {
    return request(`/admin/history${userId ? `?userId=${userId}` : ""}`);
  },

  adminGetFavorites(userId) {
    return request(`/admin/favorites${userId ? `?userId=${userId}` : ""}`);
  },

  // 系统设置：是否开放新用户注册。
  // 读取公开（登录页需判断是否展示注册入口）；修改仅限 admin。
  getRegistrationOpen(signal) {
    return request("/settings/registration", { signal });
  },

  setRegistrationOpen(open, signal) {
    return request("/settings/registration", {
      method: "POST",
      body: JSON.stringify({ open }),
      signal,
    });
  },

  // 默认播放方式（online 在线 / progressive 边下边播）。按登录用户独立存储，
  // 每个用户可设置自己的偏好；未设置时回退系统级默认。读写均需登录。
  getDefaultPlayMode(signal) {
    return request("/settings/defaultPlayMode", { signal });
  },

  setDefaultPlayMode(mode, signal) {
    return request("/settings/defaultPlayMode", {
      method: "POST",
      body: JSON.stringify({ mode }),
      signal,
    });
  },

  // 播放完成后自动删除已下载选集（仅边下边播生效）。按登录用户独立存储，
  // 默认关闭。读取/修改均须登录。
  getAutoDeletePlayed(signal) {
    return request("/settings/autoDeletePlayed", { signal });
  },

  setAutoDeletePlayed(enabled, signal) {
    return request("/settings/autoDeletePlayed", {
      method: "POST",
      body: JSON.stringify({ enabled: !!enabled }),
      signal,
    });
  },

  // 播放前网络出口拦截开关（NetworkGuard）。按登录用户独立存储，默认开启。
  // 关闭后：播放前不再检测出口、不弹窗、不中止播放。
  getNetworkGuard(signal) {
    return request("/settings/networkGuard", { signal });
  },

  setNetworkGuard(enabled, signal) {
    return request("/settings/networkGuard", {
      method: "POST",
      body: JSON.stringify({ enabled: !!enabled }),
      signal,
    });
  },

  // 出口网络区域检测（服务端视角）：cn / overseas / unknown。
  // 登录后前端调用一次，overseas 时弹窗提示资源站需国内网络。
  // silent：检测失败（上游不可达等）静默，不打扰用户。
  // refresh=true 绕过服务端 10 分钟缓存重新探测（弹窗「重新检测」用）。
  getNetworkRegion(refresh, signal) {
    return request(`/network/region${refresh ? "?refresh=1" : ""}`, {
      signal,
      silent: true,
    });
  },
};
