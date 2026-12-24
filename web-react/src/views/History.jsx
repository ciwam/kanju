import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import Cover from "../components/Cover";
import { coverURL } from "../utils/cover";
import { mainTitleOf } from "../utils/mainTitle";
import { HistoryIcon } from "../components/icons";

export default function History() {
  const navigate = useNavigate();
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const reload = () => {
      if (active) loadHistory();
    };
    loadHistory();
    // 路由切换回本页时组件会重新挂载并自动拉取；此处额外在窗口重新聚焦/
    // 标签页恢复可见时刷新，保证"观看后立刻回看历史"数据实时可见。
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", reload);
    return () => {
      active = false;
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", reload);
    };
  }, []);

  async function loadHistory() {
    setLoading(true);
    try {
      const data = await api.getHistory();
      const items = data.isSuccess ? data.data || [] : [];
      setList(items);
    } catch (e) {
      console.error("Failed to load history:", e);
    }
    setLoading(false);
  }

  function play(h) {
    // 站源模式历史（豆瓣风控降级播放）：sourceUrl 是 json_api://vod/<id>，
    // 进入站源模式详情页续播
    if (h.sourceUrl?.startsWith("json_api://vod/")) {
      const target = `/subject/source?sourceUrl=${encodeURIComponent(h.sourceUrl)}&sourceName=${encodeURIComponent(h.sourceName || "")}&sourceTitle=${encodeURIComponent(h.title || "")}&epUrl=${encodeURIComponent(h.playUrl || "")}&position=${h.position || 0}`;
      navigate(target);
      return;
    }
    const id = h.sourceUrl?.match(/subject\/(\d+)/)?.[1];
    if (id) {
      // 深链续播：带影片标识 + 上次播放的站源/线路/集（srcName/chanName/
      // epTitle/epIdx），详情页按「站源+线路+集名」精准定位续播——epUrl 是
      // 上游临时地址会失效，不能作为主键。
      const target = `/subject/${id}?epUrl=${encodeURIComponent(h.playUrl || "")}&position=${h.position || 0}&title=${encodeURIComponent(h.title || "")}&cover=${encodeURIComponent(h.cover || "")}&sourceUrl=${encodeURIComponent(h.sourceUrl || "")}`
        + `&srcName=${encodeURIComponent(h.sourceName || "")}&chanName=${encodeURIComponent(h.channelName || "")}`
        + `&epTitle=${encodeURIComponent(h.episodeTitle || "")}&epIdx=${h.episodeIndex || 0}`;
      navigate(target);
    } else {
      // startPos：历史页 Player.jsx 读取 searchParams.get("startPos")
      // 作为起播位置（此前漏传，独立播放页续播永远从 0 开始）。
      const target = `/player?url=${encodeURIComponent(h.playUrl)}&title=${encodeURIComponent(h.episodeTitle)}&videoTitle=${encodeURIComponent(h.title)}&sourceUrl=${encodeURIComponent(h.sourceUrl)}&cover=${encodeURIComponent(h.cover || "")}&startPos=${h.position || 0}`;
      navigate(target);
    }
  }

  function handleKeyDown(e, h) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      play(h);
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

  // 上次观看时间：展示精确到秒的本地时间（历史页要求可追溯具体退出时刻）。
  // created_at 在每次进度上报时都会刷新，即上次观看的最后时刻。
  function formatWatchedAt(ts) {
    if (!ts) return "";
    const d = new Date(ts);
    if (isNaN(d.getTime())) return "";
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  if (loading) return <div className="loading">加载中...</div>;

  return (
    <div className="page">
      <div className="page-hero">
        <h2>历史</h2>
        <div className="hero-sub">
          {list.length > 0 ? `共 ${list.length} 条观看记录，点击继续播放` : "观看的影片会记录在这里"}
        </div>
      </div>
      {list.length > 0 ? (
        list.map((h) => (
          <div
            key={h.id}
            className="history-item"
            role="button"
            tabIndex={0}
            aria-label={h.title}
            onClick={() => play(h)}
            onKeyDown={(e) => handleKeyDown(e, h)}
          >
            <div className="hi-cover">
              <Cover src={coverURL(h.cover)} title={h.title} phClass="hi-cover-ph" />
            </div>
            <div className="hi-info">
              <div className="hi-title">{mainTitleOf(h.title)}</div>
              <div className="hi-meta">
                {h.episodeTitle && <span className="hi-ep">{h.episodeTitle}</span>}
                {h.sourceName && <span className="hi-src">{h.sourceName}{h.channelName ? ` · ${h.channelName}` : ""}</span>}
                {h.duration > 0 && (
                  <span className="hi-progress">
                    <span className="hi-pos">{formatTimePos(h.position)}</span>
                    <span className="hi-sep">/</span>
                    <span className="hi-dur">{formatTimePos(h.duration)}</span>
                    <span className="hi-pct">{calcPercent(h.position, h.duration)}</span>
                  </span>
                )}
              </div>
              {h.duration > 0 && (
                <div className="hi-bar">
                  <span
                    className="hi-bar-fill"
                    style={{ width: calcPercent(h.position, h.duration) }}
                  />
                </div>
              )}
              <div className="hi-time">{formatWatchedAt(h.created_at) || formatWatchedAt(h.createdAt)}</div>
            </div>
          </div>
        ))
      ) : (
        <div className="empty-state">
          <span className="empty-ico"><HistoryIcon size={30} strokeWidth={1.5} /></span>
          <p className="empty-main">还没有观看记录</p>
          <p className="empty-sub">去首页挑一部影片开始观看吧</p>
          <button className="empty-cta" onClick={() => navigate("/")}>
            去首页
          </button>
        </div>
      )}
    </div>
  );
}
