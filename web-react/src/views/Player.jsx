import { useState, useEffect, useRef } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { api } from "../api";
import { logInfo, logError } from "../utils/logger";
import OfflinePlayer from "../components/OfflinePlayer";
import { downloadEpisode, resumeDownload } from "../utils/downloadManager";
import { getDownload, deleteDownload } from "../utils/offlineDb";
import BufferingOverlay from "../components/BufferingOverlay";
import {
  createHlsConfig,
  setupHlsErrorRecovery,
  setupStallRecovery,
  attachPlaybackEnhancements,
  optimizeVideoElement,
} from "../hlsConfig";

export default function Player() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const dpRef = useRef(null);
  const containerRef = useRef(null);
  const saveChainRef = useRef(Promise.resolve());
  const stallCleanupRef = useRef(null);
  const enhanceCleanupRef = useRef(null);
  const [playState, setPlayState] = useState(null);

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
  const progressiveStartPosRef = useRef(startPos);
  // 播放完成后自动删除已下载选集（仅边下边播生效），默认关闭。
  const [autoDeletePlayed, setAutoDeletePlayed] = useState(false);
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
      if (stallCleanupRef.current) stallCleanupRef.current();
      if (enhanceCleanupRef.current) enhanceCleanupRef.current();
      if (dpRef.current) {
        dpRef.current.destroy();
        dpRef.current = null;
      }
    };
  }, [url]);

  // 读取"播放完成后自动删除已下载选集"偏好（仅边下边播生效）。
  useEffect(() => {
    (async () => {
      try {
        const r = await api.getAutoDeletePlayed();
        if (r && r.isSuccess && typeof r.data.enabled === "boolean") {
          setAutoDeletePlayed(r.data.enabled);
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
    setPlayerLoading(true);
    try {
      const res = await api.getPlayUrl(url);
      if (res.isSuccess) {
        setPlayerUrl(res.url);
        setIsIframe(res.type === "iframe");
        if (res.type !== "iframe") {
          setPlayerLoading(false);
          setTimeout(() => initPlayer(res.url, res.type), 0);
          return;
        }
      } else {
        setPlayerUrl(url);
        setIsIframe(true);
      }
    } catch {
      setPlayerUrl(url);
      setIsIframe(true);
    }
    setPlayerLoading(false);
  }

  function destroyOnlinePlayer() {
    if (dpRef.current) {
      try {
        dpRef.current.destroy();
      } catch (e) {}
      dpRef.current = null;
    }
  }

  async function switchToProgressive() {
    if (!progressiveDid) return;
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
    progressiveStartPosRef.current = dpRef.current?.video?.currentTime || startPos;
    destroyOnlinePlayer();
    setPlayMode("progressive");
  }

  function switchToOnline() {
    setPlayMode("online");
    loadPlayer();
  }

  function initPlayer(videoUrl, type) {
    const container = containerRef.current;
    if (!container) return;
    if (dpRef.current) {
      dpRef.current.destroy();
      dpRef.current = null;
    }
    container.replaceChildren();

    import("dplayer")
      .then(({ default: DPlayer }) => {
        if (type === "m3u8" || videoUrl.includes(".m3u8")) {
          import("hls.js")
            .then(({ default: Hls }) => {
              const hlsConfig = createHlsConfig();
              const useNative = !Hls.isSupported();

              dpRef.current = new DPlayer({
                container,
                video: { url: videoUrl, type: "customHls" },
                customType: {
                  customHls: function (video, player) {
                    optimizeVideoElement(video);

                    if (useNative) {
                      // Safari / iOS can play HLS natively.
                      video.src = videoUrl;
                      video.play().catch(() => {});
                      return;
                    }

                    // DPlayer pre-sets <video src="...m3u8">; clear it so hls.js
                    // fully owns the element via MSE (Chrome can't play HLS
                    // natively and would otherwise error/stall on the native load).
                    try {
                      video.removeAttribute("src");
                    } catch (e) {}
                    if (video.load) {
                      try { video.load(); } catch (e) {}
                    }

                    const hls = new Hls(hlsConfig);
                    hls.loadSource(videoUrl);
                    hls.attachMedia(video);

                    let manifestResolved = false;
                    const watchdog = setTimeout(() => {
                      if (!manifestResolved) {
                        logError("[HLS] MANIFEST not parsed within 12s — trying native fallback");
                        try {
                          hls.destroy();
                          video.src = videoUrl;
                          if (video.load) video.load();
                        } catch (e) {}
                      }
                    }, 12000);

                    hls.on(Hls.Events.MANIFEST_PARSED, () => {
                      manifestResolved = true;
                      clearTimeout(watchdog);
                      logInfo("[HLS] MANIFEST_PARSED");
                      video.play().catch(() => {});
                    });

                    hls.on(Hls.Events.ERROR, (event, data) => {
                      logError("[HLS] ERROR:", data?.type, data?.details, data?.fatal);
                      if (data?.fatal && data?.type !== Hls.ErrorTypes.NETWORK_ERROR && data?.type !== Hls.ErrorTypes.MEDIA_ERROR) {
                        try {
                          hls.destroy();
                          video.src = videoUrl;
                          if (video.load) video.load();
                        } catch (e) {}
                      }
                    });

                    hls.on(Hls.Events.FRAG_BUFFERED, () => {
                      if (video.buffered.length > 0) {
                        const end = video.buffered.end(video.buffered.length - 1);
                        const current = video.currentTime;
                        if (end - current > 15) {
                          try {
                            video.buffered.start(0);
                          } catch {}
                        }
                      }
                    });

                    hls.on(Hls.Events.LEVEL_SWITCHED, (event, data) => {
                      logInfo("[HLS] Level switched:", data.level, data.auto);
                    });

                    setupHlsErrorRecovery(hls, player);
                    stallCleanupRef.current = setupStallRecovery(video, hls);
                    enhanceCleanupRef.current = attachPlaybackEnhancements({
                      hls,
                      video,
                      onChange: setPlayState,
                    });
                  },
                },
                autoplay: true,
              });
              setupEvents();
              if (startPos > 0 && dpRef.current.video) {
                dpRef.current.video.currentTime = startPos;
              }
            })
            .catch((e) => logError("Failed to load hls.js:", e));
          return;
        }
        dpRef.current = new DPlayer({
          container,
          video: { url: videoUrl, type: "auto" },
          autoplay: true,
        });
        setupEvents();
        if (startPos > 0 && dpRef.current.video) {
          dpRef.current.video.currentTime = startPos;
        }
      })
      .catch((e) => logError("Failed to load DPlayer:", e));
  }

  function setupEvents() {
    if (!dpRef.current) return;
    dpRef.current.on("pause", () => {
      if (dpRef.current?.video) saveProgress();
    });
    dpRef.current.on("error", () => {
      setIsIframe(true);
      setPlayerUrl(url);
    });
  }

  function saveProgress() {
    if (!dpRef.current?.video) return;
    saveChainRef.current = saveChainRef.current
      .then(() =>
        api.saveHistory({
          title: videoTitle || title,
          cover,
          sourceName: "",
          sourceUrl,
          episodeTitle: title,
          playUrl: url,
          position: Math.floor(dpRef.current.video.currentTime || 0),
          duration: Math.floor(dpRef.current.video.duration || 0),
        })
      )
      .catch((e) => logError("Failed to save progress:", e));
  }

  useEffect(() => {
    const interval = setInterval(() => {
      if (dpRef.current?.video) saveProgress();
    }, 15000);
    const handleBeforeUnload = () => {
      if (dpRef.current?.video) saveProgress();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      clearInterval(interval);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      if (dpRef.current?.video) saveProgress();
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
            <BufferingOverlay state={playState} />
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
    </div>
  );
}
