import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { VideoIcon } from "../components/icons";

export default function History() {
  const navigate = useNavigate();
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadHistory();
  }, []);

  async function loadHistory() {
    setLoading(true);
    try {
      const data = await api.getHistory();
      setList(data.isSuccess ? data.data || [] : []);
    } catch (e) {
      console.error("Failed to load history:", e);
    }
    setLoading(false);
  }

  function play(h) {
    const id = h.sourceUrl?.match(/subject\/(\d+)/)?.[1];
    if (id) {
      navigate(
        `/subject/${id}?epUrl=${encodeURIComponent(h.playUrl || "")}&position=${h.playPosition || 0}`
      );
    } else {
      navigate(
        `/player?url=${encodeURIComponent(h.playUrl)}&title=${encodeURIComponent(h.episodeTitle)}&videoTitle=${encodeURIComponent(h.title)}&sourceUrl=${encodeURIComponent(h.sourceUrl)}&cover=${encodeURIComponent(h.cover || "")}`
      );
    }
  }

  function formatTimePos(seconds) {
    if (!seconds && seconds !== 0) return "";
    const s = Math.floor(seconds);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
    return `${m}:${String(sec).padStart(2, "0")}`;
  }

  function calcPercent(pos, dur) {
    if (!dur || dur <= 0 || !pos) return "0%";
    return Math.min(100, Math.round((pos / dur) * 100)) + "%";
  }

  function formatAgo(ts) {
    if (!ts) return "";
    const d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    const diff = Date.now() - d;
    if (diff < 60000) return "刚刚";
    if (diff < 3600000) return Math.floor(diff / 60000) + "分钟前";
    if (diff < 86400000) return Math.floor(diff / 3600000) + "小时前";
    return d.toLocaleDateString();
  }

  function proxyCover(url) {
    if (!url) return "";
    return url.startsWith("http") ? `/api/proxy/image?url=${encodeURIComponent(url)}` : url;
  }

  if (loading) return <div className="loading">加载中...</div>;

  return (
    <div className="page">
      {list.length > 0 ? (
        list.map((h) => (
          <div key={h.id} className="history-item" onClick={() => play(h)}>
            <div className="hi-cover">
              {h.cover ? (
                <img
                  src={proxyCover(h.cover)}
                  loading="lazy"
                  alt={h.title}
                  onError={(e) => (e.target.style.display = "none")}
                />
              ) : (
                <div className="hi-cover-ph">
                  <VideoIcon size={24} color="var(--text3)" strokeWidth={1.5} />
                </div>
              )}
            </div>
            <div className="hi-info">
              <div className="hi-title">{h.title}</div>
              {(h.episodeTitle || h.duration) && (
                <div className="hi-meta">
                  {h.episodeTitle && <span className="hi-ep">{h.episodeTitle}</span>}
                  {h.duration > 0 && (
                    <span className="hi-progress">
                      <span className="hi-pos">{formatTimePos(h.playPosition)}</span>
                      <span className="hi-sep">/</span>
                      <span className="hi-dur">{formatTimePos(h.duration)}</span>
                      <span className="hi-pct">{calcPercent(h.playPosition, h.duration)}</span>
                    </span>
                  )}
                </div>
              )}
              {h.duration > 0 && (
                <div className="hi-bar">
                  <span
                    className="hi-bar-fill"
                    style={{ width: calcPercent(h.playPosition, h.duration) }}
                  />
                </div>
              )}
              <div className="hi-time">{formatAgo(h.created_at) || formatAgo(h.createdAt)}</div>
            </div>
          </div>
        ))
      ) : (
        <div className="empty-tip">暂无播放历史</div>
      )}
    </div>
  );
}
