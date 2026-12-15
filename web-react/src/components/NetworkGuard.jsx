import { useEffect, useState, useCallback, useRef, createContext, useContext } from "react";
import { api } from "../api";
import { logInfo, logWarn } from "../utils/logger";

/**
 * NetworkGuard — 出口网络守卫（检测 + 播放拦截）。
 *
 * 背景：影视资源站的播放 CDN 要求中国大陆 IP 访问，海外出口下上游返回
 * 404「请使用国内网络访问」，在线播放只会表现为「视频加载失败」。此守卫
 * 由后端用与播放解析完全一致的网络路径（ssrfSafeTransport 直连）判断出口
 * 对资源站 CDN 的可达性，并在播放前拦截。
 *
 * 两种模式：
 *   1. notice（登录后自动检测一次）：仅提示，不阻断，可「今日不再提示」；
 *   2. blocked（播放前 ensurePlayable 判定不可达）：阻断播放并弹窗，
 *      不提供永久忽略（拦截属功能性保护），但给「重新检测」便于用户
 *      调整代理规则后立即恢复。
 *
 * 设计取舍：
 *   - 检测异常（后端未升级/上游超时）一律放行，宁可漏拦不可误伤；
 *   - 服务端结果缓存 10 分钟，播放前检查命中缓存时耗时 ~1ms，无感；
 *   - 「重新检测」传 refresh=1 绕过缓存，用户改完代理可立即验证。
 */

const DISMISS_KEY = "networkRegionNoticeDismissedAt";
const DISMISS_TTL = 24 * 60 * 60 * 1000;

const NetworkGuardContext = createContext(null);

/** 播放前调用：返回 true 表示可播放；false 表示已弹出拦截提示，调用方应中止播放。 */
export function useNetworkGuard() {
  const ctx = useContext(NetworkGuardContext);
  return ctx || { ensurePlayable: async () => true };
}

function dismissedRecently() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return at > 0 && Date.now() - at < DISMISS_TTL;
  } catch {
    return false;
  }
}

export function NetworkGuardProvider({ children }) {
  const [notice, setNotice] = useState(null); // { country, ip, provider, ... }
  const [blocked, setBlocked] = useState(false); // true = 播放拦截模式
  const [checking, setChecking] = useState(false);
  const [guardEnabled, setGuardEnabled] = useState(true); // 用户级开关（默认开启）
  const guardEnabledRef = useRef(true); // 同步标记：ensurePlayable 立即可读
  // 并发去重：同一时刻多个播放请求只探一次
  const inflightRef = useRef(null);

  const query = useCallback(async (refresh) => {
    if (inflightRef.current && !refresh) return inflightRef.current;
    const p = api
      .getNetworkRegion(refresh)
      .catch((e) => {
        logWarn("[NetworkGuard] 检测失败:", e?.message);
        return null;
      })
      .finally(() => {
        inflightRef.current = null;
      });
    inflightRef.current = p;
    return p;
  }, []);

  // 读取用户级开关（登录后一次；失败保持默认开启，宁可多拦不漏放）
  useEffect(() => {
    (async () => {
      try {
        const res = await api.getNetworkGuard();
        if (res?.isSuccess && typeof res.data?.enabled === "boolean") {
          guardEnabledRef.current = res.data.enabled;
          setGuardEnabled(res.data.enabled);
        }
      } catch {
        /* 读取失败保持默认开启 */
      }
    })();
  }, []);

  // 播放前守卫：不可达则弹窗并返回 false 由调用方中止播放。
  // 用户在设置里关闭该功能时直接放行（不检测、不弹窗）。
  const ensurePlayable = useCallback(async () => {
    if (!guardEnabledRef.current) return true;
    setChecking(true);
    try {
      const resp = await query(false);
      const data = resp?.data;
      logInfo("[NetworkGuard] ensurePlayable region:", data?.region, data?.provider);
      if (data && data.region === "overseas") {
        setBlocked(true);
        setNotice(data);
        return false;
      }
      return true;
    } finally {
      setChecking(false);
    }
  }, [query]);

  // 登录后自动检测一次（仅提示模式）；开关关闭时不检测
  useEffect(() => {
    if (!guardEnabled) return;
    (async () => {
      const resp = await query(false);
      const data = resp?.data;
      if (data && data.region === "overseas" && !dismissedRecently()) {
        setBlocked(false);
        setNotice(data);
      }
    })();
  }, [query, guardEnabled]);

  // 供设置页切换：同步 ref 与远端
  const setGuardEnabledWithSync = useCallback(async (enabled) => {
    guardEnabledRef.current = enabled;
    setGuardEnabled(enabled);
    if (!enabled) {
      // 关闭时清掉现有提示/拦截
      setNotice(null);
      setBlocked(false);
    }
    try {
      await api.setNetworkGuard(enabled);
    } catch (e) {
      logWarn("[NetworkGuard] 保存开关失败:", e?.message);
    }
  }, []);

  const dismiss = useCallback(() => {
    const wasBlocked = blocked;
    setNotice(null);
    setBlocked(false);
    // 仅「提示模式」写忽略标记；拦截模式不写（下次播放仍要拦）
    if (!wasBlocked) {
      try {
        localStorage.setItem(DISMISS_KEY, String(Date.now()));
      } catch {}
    }
  }, [blocked]);

  const recheck = useCallback(async () => {
    setNotice(null);
    setBlocked(false);
    setChecking(true);
    try {
      const resp = await query(true);
      const data = resp?.data;
      if (data && data.region === "overseas") {
        // 仍不可达：维持当前模式再次提示（提示模式同时写入忽略标记，
        // 避免用户点一次「重新检测」就被反复打扰）
        setNotice(data);
        if (!blocked) {
          try {
            localStorage.setItem(DISMISS_KEY, String(Date.now()));
          } catch {}
        }
      } else if (data && data.region === "cn") {
        setNotice({ ...data, _ok: true });
      }
    } finally {
      setChecking(false);
    }
  }, [query, blocked]);

  // 恢复可达：短暂展示成功态后自动关闭
  useEffect(() => {
    if (notice?._ok) {
      const t = setTimeout(() => setNotice(null), 2000);
      return () => clearTimeout(t);
    }
  }, [notice]);

  const ipLine = notice
    ? `出口 IP ${notice.ip || "未知"}${notice.country ? `，归属 ${notice.country}` : ""}`
    : "";

  return (
    <NetworkGuardContext.Provider value={{ ensurePlayable, guardEnabled, setGuardEnabled: setGuardEnabledWithSync }}>
      {children}
      {notice && (
        <div className="network-modal-overlay" role="dialog" aria-modal="true">
          <div className="network-modal">
            <div className={`network-modal-icon${blocked ? " danger" : ""}`} aria-hidden="true">
              {notice._ok ? (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6L9 17l-5-5" />
                </svg>
              ) : (
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              )}
            </div>

            {notice._ok ? (
              <>
                <h3 className="network-modal-title">网络已恢复可播放</h3>
                <div className="network-modal-body">
                  <p>资源站 CDN 已可达，现在可以正常播放了。</p>
                </div>
                <div className="network-modal-actions">
                  <button className="network-modal-btn primary" onClick={dismiss}>
                    好
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="network-modal-title">
                  {blocked ? "当前网络无法播放，已中止" : "当前网络可能无法播放"}
                </h3>
                <div className="network-modal-body">
                  <p>
                    检测到访问影视资源站（如量子资源）的
                    <strong>网络出口在海外</strong>
                    {notice.ip ? `（${ipLine}）` : null}
                    ，其播放服务器仅允许中国大陆网络访问。
                    {blocked
                      ? "为避免播放失败，本次播放已中止。"
                      : "此状态下在线播放会提示「视频加载失败」。"}
                  </p>
                  <p className="network-modal-hint">
                    该结论来自对资源站 CDN 的直接探测，与实际播放链路一致。常见原因：代理 /
                    加速软件按分流规则把资源站域名送往海外节点。处理办法：把资源站域名
                    （如 *.cdnlz*.com、*.lziapi.com）设为直连（DIRECT），或暂时关闭代理后点「重新检测」。
                  </p>
                </div>
                <div className="network-modal-actions">
                  <button className="network-modal-btn" onClick={recheck} disabled={checking}>
                    {checking ? "检测中..." : "重新检测"}
                  </button>
                  <button className="network-modal-btn primary" onClick={dismiss}>
                    {blocked ? "知道了" : "今日不再提示"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </NetworkGuardContext.Provider>
  );
}
