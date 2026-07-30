import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { VideoIcon, TvIcon, CheckIcon } from "../components/icons";

export default function Cctv() {
  const [searchParams] = useSearchParams();
  const [channels, setChannels] = useState([]);
  const [currentChannel, setCurrentChannel] = useState(null);
  const [toastMsg, setToastMsg] = useState("");
  const dpRef = useRef(null);
  const containerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const selectTimerRef = useRef(null);

  useEffect(() => {
    loadChannels();
    checkSourcesAsync();
    return () => {
      if (dpRef.current) {
        dpRef.current.destroy();
        dpRef.current = null;
      }
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (selectTimerRef.current) clearTimeout(selectTimerRef.current);
    };
  }, []);

  async function loadChannels() {
    try {
      const data = await api.getLiveChannels();
      if (data.isSuccess && data.data) {
        const cctvChannels = data.data.filter((c) => c.name.includes("CCTV"));
        setChannels(cctvChannels);
        if (cctvChannels.length) {
          const target = searchParams.get("ch") || "CCTV1";
          const found = cctvChannels.find((c) => c.name === target) || cctvChannels[0];
          selectChannel(found);
        }
      }
    } catch (e) {
      console.error("Failed to load channels:", e);
    }
  }

  function selectChannel(ch) {
    setCurrentChannel(ch);
    if (dpRef.current) {
      dpRef.current.destroy();
      dpRef.current = null;
    }
    if (selectTimerRef.current) clearTimeout(selectTimerRef.current);
    selectTimerRef.current = setTimeout(() => initPlayer(ch.url), 0);
  }

  function initPlayer(url) {
    const container = containerRef.current;
    if (!container) return;

    if (url.includes(".m3u8")) {
      Promise.all([import("dplayer"), import("hls.js")])
        .then(([{ default: DPlayer }, { default: Hls }]) => {
          dpRef.current = new DPlayer({
            container,
            video: { url, type: "customHls" },
            customType: {
              customHls: function (video, player) {
                const hls = new Hls();
                hls.loadSource(video.src);
                hls.attachMedia(player.video);
              },
            },
            autoplay: true,
          });
        })
        .catch((e) => console.error("Failed to load player:", e));
    } else {
      import("dplayer")
        .then(({ default: DPlayer }) => {
          dpRef.current = new DPlayer({
            container,
            video: { url, type: "auto" },
            autoplay: true,
          });
        })
        .catch((e) => console.error("Failed to load DPlayer:", e));
    }
  }

  async function checkSourcesAsync() {
    try {
      const res = await api.checkLiveChannels();
      if (res.isSuccess && res.updated?.length) {
        const refreshed = await api.getLiveChannels();
        if (refreshed.isSuccess && refreshed.data) {
          const cctvChannels = refreshed.data.filter((c) => c.name.includes("CCTV"));
          setChannels(cctvChannels);
          if (currentChannel) {
            const updated = cctvChannels.find((c) => c.name === currentChannel.name);
            if (updated && updated.url !== currentChannel.url) {
              setCurrentChannel(updated);
              if (dpRef.current) {
                dpRef.current.destroy();
                dpRef.current = null;
              }
              if (selectTimerRef.current) clearTimeout(selectTimerRef.current);
              selectTimerRef.current = setTimeout(() => initPlayer(updated.url), 0);
            }
          }
        }
        showToast(`已更新 ${res.updated.length} 个频道源：${res.updated.join("、")}`);
      }
    } catch (e) {
      console.error("Failed to check sources:", e);
    }
  }

  function showToast(msg) {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(""), 5000);
  }

  return (
    <div className="cctv-page">
      <div className="cctv-layout">
        <div className="player-area">
          {!currentChannel ? (
            <div className="player-placeholder">
              <VideoIcon size={64} color="var(--text3)" strokeWidth={1.5} />
              <p>选择频道开始播放</p>
            </div>
          ) : (
            <div ref={containerRef} className="dplayer-container" />
          )}
        </div>
        <div className="channel-sidebar">
          <div className="sidebar-header">
            <h3>频道列表</h3>
          </div>
          <div className="channel-list">
            {channels.map((ch) => (
              <div
                key={ch.name}
                className={`channel-item ${currentChannel?.name === ch.name ? "active" : ""}`}
                onClick={() => selectChannel(ch)}
              >
                <TvIcon className="channel-icon" size={20} />
                <span className="channel-name">{ch.name}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {toastMsg && (
        <div className="toast">
          <CheckIcon size={16} />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
