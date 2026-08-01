import { useState, useEffect, useRef } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { api } from "../api";
import { logInfo, logError } from "../utils/logger";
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

  useEffect(() => {
    if (!url) {
      setError("缺少播放地址");
      setPlayerLoading(false);
      return;
    }
    loadPlayer();
    return () => {
      if (stallCleanupRef.current) stallCleanupRef.current();
      if (enhanceCleanupRef.current) enhanceCleanupRef.current();
      if (dpRef.current) {
        dpRef.current.destroy();
        dpRef.current = null;
      }
    };
  }, [url]);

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
      <div className="player-container">
        {playerLoading ? (
          <div className="player-loading">加载中...</div>
        ) : isIframe ? (
          <iframe
            src={`/api/proxy/page?url=${encodeURIComponent(playerUrl)}`}
            className="player-iframe"
            allowFullScreen
            allow="autoplay; fullscreen; picture-in-picture"
            title="视频播放器"
          />
        ) : (
          <div className="player-dp-wrap">
            <div ref={containerRef} className="dplayer-container" />
            <BufferingOverlay state={playState} />
          </div>
        )}
      </div>
    </div>
  );
}
