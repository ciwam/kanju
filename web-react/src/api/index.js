import { logInfo, logWarn, logError, now, fmtDur } from "../utils/logger";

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

async function request(url, options = {}) {
  const { signal, ...fetchOptions } = options;
  const token = localStorage.getItem("token");
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  const t0 = now();
  const method = fetchOptions.method || "GET";
  logInfo(
    `[API] → ${method} ${url}`,
    fetchOptions.body ? JSON.parse(fetchOptions.body) : undefined
  );
  let resp;
  try {
    resp = await fetch(`${API_BASE}${url}`, {
      headers,
      signal,
      ...fetchOptions,
    });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    logError(`[API] ← ${url} FAILED dur=${fmtDur(now() - t0)}`, e);
    notifyError();
    throw new ServerError("无法连接到服务器，请检查后端服务是否启动");
  }

  if (!resp.ok) {
    logWarn(`[API] ← ${url} HTTP ${resp.status} dur=${fmtDur(now() - t0)}`);
    notifyError();
    throw new ServerError(`服务器错误: ${resp.status}`);
  }

  try {
    const json = await resp.json();
    const dur = fmtDur(now() - t0);
    logInfo(
      `[API] ← ${url} dur=${dur}`,
      json && json.isSuccess,
      Array.isArray(json?.data) ? `data[${json.data.length}]` : ""
    );
    return json;
  } catch {
    logError(`[API] ← ${url} response parse failed dur=${fmtDur(now() - t0)}`);
    notifyError();
    throw new ServerError("服务器响应格式错误");
  }
}

export const api = {
  search(keyword, sourceName = "", signal) {
    return request("/search", {
      method: "POST",
      body: JSON.stringify({ keyword, sourceName }),
      signal,
    });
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
    return request("/sources", { signal });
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

  checkLiveChannels(signal) {
    return request("/live/check", { method: "POST", signal });
  },

  getDouban(type, tag, limit = 20, start = 0, sort = "", signal) {
    let url = `/douban?type=${type}&tag=${encodeURIComponent(tag)}&limit=${limit}&start=${start}`;
    if (sort) url += `&sort=${encodeURIComponent(sort)}`;
    return request(url, { signal });
  },

  getDoubanSubject(id, cover = "", signal) {
    let url = `/douban/subject?id=${id}`;
    if (cover) url += `&cover=${encodeURIComponent(cover)}`;
    return request(url, { signal });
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

  logout(token) {
    return request("/auth/logout", { method: "POST" });
  },

  getMe(token) {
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
};
