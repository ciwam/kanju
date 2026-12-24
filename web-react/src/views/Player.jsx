import { useState, useEffect, useRef } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { api } from "../api";
import { logInfo, logWarn, logError } from "../utils/logger";
import OfflinePlayer from "../components/OfflinePlayer";
import { downloadEpisode, resumeDownload } from "../utils/downloadManager";
import { getDownload, deleteDownload } from "../utils/offlineDb";
import BufferingOverlay from "../components/BufferingOverlay";
import MobileFullscreenLock from "../components/MobileFullscreenLock";
import useDPlayer from "../hooks/useDPlayer";
import { useNetworkGuard } from "../components/NetworkGuard";

export default function Player() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const containerRef = useRef(null);
  const saveChainRef = useRef(Promise.resolve());
  const [playState, setPlayState] = useState(null);
  const [fatalMsg, setFatalMsg] = useState("");
  const { ensurePlayable } = useNetworkGuard();
  const { init: initDPlayer, destroy: destroyDPlayer, dpRef } = useDPlayer({
    containerRef,
    onState: setPlayState,
    // hls 重试耗尽/不可恢复错误：结束缓冲转圈，显示明确提示（旧实现静默
    // destroy，video 停在无数据状态，转圈永不解除——历史续播旧 URL 失效时
    // 表现为「一直在缓冲中」）。
    onFatal: (reasonType, details) => {
      setFatalMsg(
        reasonType === "network"
          ? "播放源连接失败（链接可能已失效），请返回重新选择其他播放源"
          : `播放出错：${details || "未知错误"}，请返回重新选择其他播放源`
      );
    },
  });

  const url = searchParams.get("url") || "";
  const title = searchParams.get("title") || "";
  const videoTitle = searchParams.get("videoTitle") || "";
  const sourceUrl = searchParams.get("sourceUrl") || "";
  const cover = searchParams.get("cover") || "";
  const startPos = parseInt(searchParams.get("startPos")) || 0;

  const [playerUrl, setPlayerUrl] = useState("");
  const [playerLoading, setPlayerLoading] = useState(true);
  const [isIframe, setIsIframe] = useState(false);
  const [error, setError] = useState("");

  // 边下边播：仅当跳转携带 sid/sn/cn/et（详情页进入）时可用，历史/直播不触发。
  const sid = searchParams.get("sid") || "";
  const sn = searchParams.get("sn") || "";
  const cn = searchParams.get("cn") || "";
  const et = searchParams.get("et") || "";
  const progressiveDid =
    sid && sn && cn && et ? `${sid}::${sn}::${cn}::${et}` : null;
  const [playMode, setPlayMode] = useState("online");
  // getPlayUrl 返回的媒体类型（m3u8/mp4/...）：initPlayer 固定传 "auto" 会
  // 丢弃它，m3u8 直链走 DPlayer auto 路径不挂 hls.js（部分环境可播但无
  // ABR/错误恢复），类型明确时传给 useDPlayer 走对应分支。
  const playerTypeRef = useRef("auto");
  const progressiveStartPosRef = useRef(startPos);
  // 播放完成后自动删除已下载选集（仅边下边播生效），默认关闭。
  const autoDeleteRef = useRef(false);

  useEffect(() => {
    if (!url) {
      setError("缺少播放地址");
      setPlayerLoading(false);
      return;
    }
    // 先读后台默认播放方式：progressive 且携带 sid/sn/cn/et 时直接边下边播，
    // 否则走默认在线播放。读取失败回退在线。
    (async () => {
      let mode = "online";
      try {
        const r = await api.getDefaultPlayMode();
        if (r && r.isSuccess && (r.data.mode === "progressive" || r.data.mode === "online")) {
          mode = r.data.mode;
        }
      } catch (e) {}
      if (progressiveDid && mode === "progressive") {
        switchToProgressive();
      } else {
        loadPlayer();
      }
    })();
    return () => {
      // 销毁播放器前先保存进度：本 effect 注册早于进度保存 effect，
      // cleanup 先执行——若先 destroy（dpRef 置 null），进度 effect
      // cleanup 里的 saveProgress 会短路，最终进度永不落库。
      if (dpRef.current?.video) saveProgress();
      destroyDPlayer();
    };
  }, [url]);

  // 读取"播放完成后自动删除已下载选集"偏好（仅边下边播生效）。
  useEffect(() => {
    (async () => {
      try {
        const r = await api.getAutoDeletePlayed();
        if (r && r.isSuccess && typeof r.data.enabled === "boolean") {
          autoDeleteRef.current = r.data.enabled;
        }
      } catch (e) {}
    })();
  }, []);

  // 选集播放完毕：若开启自动删除且为边下边播，仅清理该选集的本地下载。
  async function handleEpisodeEnded(downloadId) {
    if (playMode !== "progressive" || !downloadId) return;
    if (!autoDeleteRef.current) return;
    try {
      await deleteDownload(downloadId);
      logInfo("[auto-delete] 播放完成，已删除本地边下边播选集:", downloadId);
    } catch (e) {
      logError("[auto-delete] 删除本地选集失败:", e);
    }
  }

  async function loadPlayer() {
    // 播放前出口网络守卫：海外出口直接中止（弹窗由 NetworkGuard 提供）
    if (!(await ensurePlayable())) {
      logWarn("[Player] 网络出口不可达资源站，已中止播放");
      return;
    }
    setPlayerLoading(true);
    setFatalMsg("");
    // 播放地址本身已是媒体（m3u8/mp4/flv）时，解析失败也不能降级 iframe——
    // 把视频地址塞进 /api/proxy/page 的 iframe 只会黑屏，应直接给出错误提示。
    const isMediaUrl = /\.(m3u8|mp4|flv|mpd)(\?|$)/i.test(url);
    const isMediaM3u8 = (u) => /\.(m3u8|m3u)(\?|$)/i.test(u);
    try {
      const res = await api.getPlayUrl(url);
      if (res.isSuccess) {
        setPlayerUrl(res.url);
        setIsIframe(res.type === "iframe");
        if (res.type !== "iframe") {
          playerTypeRef.current = res.type || "auto";
          // 播放器初始化交由 useEffect(playerUrl) 触发：确保容器渲染提交后
          // 再执行（setTimeout(0) 会在 React 提交前运行导致 containerRef 为 null）
          setPlayerLoading(false);
          return;
        }
      } else if (isMediaUrl) {
        setPlayerUrl(url);
        setIsIframe(false);
        playerTypeRef.current = isMediaM3u8(url) ? "m3u8" : "auto";
      } else {
        setPlayerUrl(url);
        setIsIframe(true);
      }
    } catch {
      setPlayerUrl(url);
      setIsIframe(!isMediaUrl);
    }
    setPlayerLoading(false);
  }

  // 非 iframe 播放地址就绪后初始化播放器（渲染提交后 containerRef 必非 null）
  useEffect(() => {
    if (!playerUrl || isIframe) return;
    initPlayer(playerUrl, playerTypeRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerUrl, isIframe]);

  function destroyOnlinePlayer() {
    destroyDPlayer();
  }

  async function switchToProgressive() {
    if (!progressiveDid) return;
    progressiveStartPosRef.current = dpRef.current?.video?.currentTime || startPos;
    // 边下边播起点写入历史（在线路径由 loadPlayer 起点写入；离线播放器
    // 持有 video，进度由 onProgress 回调周期上报）。
    saveProgressWith(
      progressiveStartPosRef.current,
      dpRef.current?.video?.duration || 0
    );
    try {
      const existing = await getDownload(progressiveDid);
      const s = existing?.status;
      if (!existing || s === "queued" || s === "error") {
        await downloadEpisode({
          id: progressiveDid,
          subjectId: sid,
          title: videoTitle || title,
          episodeTitle: videoTitle || "",
          cover,
          sourceName: sn,
          epUrl: url,
        });
      } else if (s === "paused") {
        await resumeDownload(progressiveDid);
      }
    } catch (e) {
      logError("[progressive] 启动下载失败", e);
    }
    destroyOnlinePlayer();
    setPlayMode("progressive");
  }

  // 边下边播的周期进度上报：OfflinePlayer 回调，写历史。
  function handleOfflineProgress({ currentTime, duration }) {
    saveProgressWith(currentTime, duration);
  }

  function switchToOnline() {
    setPlayMode("online");
    loadPlayer();
  }

  function initPlayer(videoUrl, type) {
    initDPlayer(videoUrl, type, {
      startPos,
      onReady: () => setupEvents(),
    });
  }

  function setupEvents() {
    if (!dpRef.current) return;
    dpRef.current.on("pause", () => {
      if (dpRef.current?.video) saveProgress();
    });
    dpRef.current.on("error", () => {
      // 媒体地址（m3u8/mp4/flv）播放失败不降级 iframe（只会黑屏），
      // 仅当原始地址本身是网页播放页时才回退 iframe。
      if (/\.(m3u8|mp4|flv|mpd)(\?|$)/i.test(url)) {
        logWarn("[Player] 媒体播放失败，不降级 iframe（媒体地址 iframe 无意义）");
        return;
      }
      setIsIframe(true);
      setPlayerUrl(url);
    });
  }

  function saveProgress() {
    if (!dpRef.current?.video) return;
    saveProgressWith(dpRef.current.video.currentTime, dpRef.current.video.duration);
  }

  // 通用历史保存：在线播放读 dpRef 的 video；边下边播由 OfflinePlayer
  // 的 onProgress 回调传入离线 video 的实际进度。
  function saveProgressWith(position, duration) {
    saveChainRef.current = saveChainRef.current
      .then(() =>
        api.saveHistory({
          title: videoTitle || title,
          cover,
          sourceName: "",
          sourceUrl,
          episodeTitle: title,
          playUrl: url,
          position: Math.floor(position || 0),
          duration: Math.floor(duration || 0),
        })
      )
      .catch((e) => logError("Failed to save progress:", e));
  }

  // pagehide/beforeunload 场景的进度保存：普通 fetch 在页面卸载时会被取消，
  // 移动端关标签页仍丢最后一次进度。keepalive 让请求脱离页面生命周期存活。
  function saveProgressOnUnload() {
    if (!dpRef.current?.video) return;
    const v = dpRef.current.video;
    // 不走 saveChainRef（卸载时链上 promise 未必有机会执行），直接发
    api
      .saveHistoryRaw({
        title: videoTitle || title,
        cover,
        sourceName: "",
        sourceUrl,
        episodeTitle: title,
        playUrl: url,
        position: Math.floor(v.currentTime || 0),
        duration: Math.floor(v.duration || 0),
      })
      .catch(() => {});
  }

  useEffect(() => {
    const interval = setInterval(() => {
      if (dpRef.current?.video) saveProgress();
    }, 15000);
    // 移动端（iOS Safari）切后台/关闭标签页不触发 beforeunload，
    // 必须监听 pagehide 与 visibilitychange 才能保住最后的播放进度。
    // 卸载路径用 saveProgressOnUnload（keepalive fetch）：普通 fetch 随
    // 页面卸载被取消，visibilitychange hidden 后页面随时可能冻结。
    const handleBeforeUnload = () => saveProgressOnUnload();
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") saveProgressOnUnload();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handleBeforeUnload);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handleBeforeUnload);
      document.removeEventListener("visibilitychange", handleVisibility);
      saveProgressOnUnload();
    };
  }, []);

  if (error) {
    return (
      <div className="page error-box">
        <p>{error}</p>
        <button className="back-btn" onClick={() => navigate(-1)}>
          返回
        </button>
      </div>
    );
  }

  return (
    <div className="player-page">
      <div className="player-header">
        <button className="back-btn" onClick={() => navigate(-1)}>
          ← 返回
        </button>
        <span className="player-title">{videoTitle || title}</span>
      </div>
      <div className="player-container" style={{ position: "relative" }}>
        {playMode === "progressive" && progressiveDid ? (
          <div className="player-dp-wrap">
            <OfflinePlayer
              downloadId={progressiveDid}
              startPos={progressiveStartPosRef.current}
              onEnded={() => handleEpisodeEnded(progressiveDid)}
              onProgress={handleOfflineProgress}
            />
          </div>
        ) : playerLoading ? (
          <div className="player-loading">加载中...</div>
        ) : isIframe ? (
          <iframe
            src={`/api/proxy/page?url=${encodeURIComponent(playerUrl)}`}
            className="player-iframe"
            allowFullScreen
            allow="autoplay; fullscreen; picture-in-picture"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            title="视频播放器"
          />
        ) : (
          <div className="player-dp-wrap">
            <div ref={containerRef} className="dplayer-container" />
            <BufferingOverlay state={fatalMsg ? null : playState} />
            {fatalMsg && (
              <div className="player-empty" style={{ position: "absolute", inset: 0, zIndex: 5 }}>
                <p>{fatalMsg}</p>
                <button className="back-btn" onClick={() => navigate(-1)}>
                  返回
                </button>
              </div>
            )}
          </div>
        )}

        {!playerLoading && !isIframe && progressiveDid && (
          <div
            className="player-mode-switch"
            style={{
              position: "absolute",
              top: 8,
              right: 8,
              zIndex: 6,
              display: "flex",
              gap: 6,
              background: "rgba(0,0,0,0.5)",
              borderRadius: 6,
              padding: 4,
            }}
          >
            <button
              type="button"
              onClick={switchToOnline}
              style={{
                border: "none",
                borderRadius: 4,
                padding: "4px 10px",
                fontSize: 12,
                cursor: "pointer",
                color: playMode === "online" ? "#fff" : "rgba(255,255,255,0.7)",
                background: playMode === "online" ? "#378ADD" : "transparent",
              }}
            >
              在线
            </button>
            <button
              type="button"
              onClick={switchToProgressive}
              style={{
                border: "none",
                borderRadius: 4,
                padding: "4px 10px",
                fontSize: 12,
                cursor: "pointer",
                color: playMode === "progressive" ? "#fff" : "rgba(255,255,255,0.7)",
                background: playMode === "progressive" ? "#378ADD" : "transparent",
              }}
            >
              边下边播
            </button>
          </div>
        )}
      </div>
      {/* 移动端全屏锁：锁定后拦截屏幕点击，防误触唤出控制栏 */}
      <MobileFullscreenLock dpRef={dpRef} />
    </div>
  );
}
