import { useState, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { api } from "../api";
import { VideoIcon, ErrorIcon, PlayIcon, HeartIcon } from "../components/icons";
import { logInfo, logWarn, logError, now, fmtDur } from "../utils/logger";

export default function Detail() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const url = searchParams.get("url") || "";
  const titleParam = searchParams.get("title") || "";
  const sourceParam = searchParams.get("source") || "";

  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isFavorited, setIsFavorited] = useState(false);
  const [playerUrl, setPlayerUrl] = useState("");
  const [playerLoading, setPlayerLoading] = useState(false);
  const [activeEp, setActiveEp] = useState(null);
  const [showPlayer, setShowPlayer] = useState(false);

  const title = titleParam || detail?.title || "未知影片";
  const firstEpisode = detail?.channels?.[0]?.episodes?.[0];

  useEffect(() => {
    if (!url) {
      setError("缺少参数");
      setLoading(false);
      return;
    }
    loadDetail();
    checkFavorite();
  }, [url]);

  async function loadDetail() {
    setLoading(true);
    const t0 = now();
    logInfo("[Detail] 加载详情(开始搜索播放源):", url, "source=", sourceParam, "title=", titleParam);
    try {
      const data = await api.getDetail(url, sourceParam, titleParam);
      if (data.isSuccess) {
        setDetail(data);
        const chCount = data.channels?.length ?? 0;
        logInfo(`[Detail] 详情加载完成 channels=${chCount} dur=${fmtDur(now() - t0)}`);
      } else {
        setError(data.errorMsg || "获取详情失败");
        logWarn(`[Detail] 详情加载失败 dur=${fmtDur(now() - t0)} msg=${data.errorMsg || ""}`);
      }
    } catch {
      setError("网络错误，请稍后重试");
      logError(`[Detail] 详情加载异常 dur=${fmtDur(now() - t0)}`);
    }
    setLoading(false);
  }

  async function checkFavorite() {
    try {
      const favRes = await api.getFavorites();
      if (favRes.isSuccess && favRes.data) {
        setIsFavorited(favRes.data.some((f) => f.detailUrl === url));
      }
    } catch (e) {
      logError("Failed to check favorite:", e);
    }
  }

  async function loadPlayer(ep) {
    setActiveEp(ep);
    setPlayerLoading(true);
    setPlayerUrl("");
    const t0 = now();
    logInfo("[Play] 请求播放地址:", ep.url, "ep=", ep.title);
    try {
      const data = await api.getPlayUrl(ep.url);
      if (data.isSuccess) {
        logInfo(`[Play] 播放地址解析: url=${data.url} type=${data.type} dur=${fmtDur(now() - t0)}`);
        setPlayerUrl(data.url);
      } else {
        logWarn(`[Play] 解析失败，回退到原始地址: ${ep.url} dur=${fmtDur(now() - t0)}`);
        setPlayerUrl(ep.url);
      }
    } catch {
      logWarn(`[Play] 请求异常，回退到原始地址: ${ep.url} dur=${fmtDur(now() - t0)}`);
      setPlayerUrl(ep.url);
    }
    setPlayerLoading(false);
  }

  function playFirst() {
    if (!firstEpisode) return;
    setShowPlayer(true);
    loadPlayer(firstEpisode);
  }

  function switchEp(ep) {
    if (ep.url === activeEp?.url) return;
    setShowPlayer(true);
    loadPlayer(ep);
  }

  async function toggleFavorite() {
    try {
      if (isFavorited) {
        await api.removeFavorite(url);
      } else {
        await api.saveFavorite({
          title: titleParam,
          cover: detail?.cover || "",
          detailUrl: url,
          sourceName: detail?.source || "",
        });
      }
      setIsFavorited(!isFavorited);
    } catch (e) {
      logError("Failed to toggle favorite:", e);
    }
  }

  if (loading) {
    return (
      <div className="page">
        <div className="sk-layout">
          <div className="sk-player skeleton" />
          <div className="sk-info">
            <div className="skeleton" style={{ width: "70%", height: 24, marginBottom: 12 }} />
            <div className="skeleton" style={{ width: "50%", height: 14, marginBottom: 8 }} />
            <div className="skeleton" style={{ width: "60%", height: 14, marginBottom: 8 }} />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="page error-box">
        <ErrorIcon size={48} color="var(--text3)" strokeWidth={1.5} />
        <p>{error}</p>
        <button className="back-btn" onClick={() => navigate(-1)}>
          返回
        </button>
      </div>
    );
  }

  return (
    <div className="page new-detail">
      <div className="detail-top">
        <div className="detail-player">
          {!showPlayer && firstEpisode ? (
            <div className="player-poster" onClick={playFirst}>
              {detail?.cover ? (
                <img src={detail.cover} className="poster-img" alt={title} />
              ) : (
                <div className="poster-placeholder">
                  <VideoIcon size={48} color="var(--text3)" strokeWidth={1.5} />
                </div>
              )}
              <div className="play-overlay">
                <div className="play-btn-circle">
                  <PlayIcon size={24} />
                </div>
                <span className="play-hint">点击播放 第1集</span>
              </div>
            </div>
          ) : playerLoading ? (
            <div className="player-loading">加载播放源...</div>
          ) : playerUrl ? (
            <iframe
              src={`/api/proxy/page?url=${encodeURIComponent(playerUrl)}`}
              className="player-iframe"
              allowFullScreen
              allow="autoplay; fullscreen; picture-in-picture"
              title="视频播放器"
            />
          ) : (
            <div className="player-empty">
              <VideoIcon size={32} color="var(--text3)" strokeWidth={1.5} />
              <p>暂无播放源</p>
            </div>
          )}
        </div>
        <div className="detail-info">
          <h1 className="di-title">{title}</h1>
          <p className="di-subtitle">
            {detail?.year && <>{detail.year}</>}
            {detail?.region && <> · {detail.region}</>}
            {detail?.episodes && <> · {detail.episodes} 集</>}
          </p>
          {detail?.rating && (
            <div className="di-rating">
              <span className="star">★</span>
              <span className="rating-num">{detail.rating}</span>
            </div>
          )}
          <div className="di-meta">
            {detail?.directors?.length > 0 && (
              <div className="meta-row">
                <span className="meta-label">导演</span>
                <span className="meta-value">{detail.directors.join(" / ")}</span>
              </div>
            )}
            {detail?.actors?.length > 0 && (
              <div className="meta-row">
                <span className="meta-label">演员</span>
                <span className="meta-value">{detail.actors.slice(0, 6).join(" / ")}</span>
              </div>
            )}
            {detail?.genres?.length > 0 && (
              <div className="meta-row">
                <span className="meta-label">类型</span>
                <span className="meta-tags">
                  {detail.genres.map((g) => (
                    <span key={g} className="tag">
                      {g}
                    </span>
                  ))}
                </span>
              </div>
            )}
          </div>
          <div className="di-actions">
            <button
              className={`action-btn ${isFavorited ? "favorited" : "primary"}`}
              onClick={toggleFavorite}
            >
              <HeartIcon size={16} filled />
              {isFavorited ? "已收藏" : "收藏"}
            </button>
          </div>
          <div className="di-intro">
            {detail?.intro ? (
              <p className="di-intro-text">{detail.intro.replace(/&[a-z]+;/gi, "").trim()}</p>
            ) : (
              <p className="di-intro-pending">
                <span className="intro-sk-line" style={{ width: "90%" }} />
                <span className="intro-sk-line" style={{ width: "75%" }} />
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="detail-episodes">
        <h3 className="section-title">选集</h3>
        {detail?.channels?.map((ch, ci) => (
          <div key={ci} className="channel-block">
            <div className="channel-header">
              <PlayIcon size={16} color="var(--accent)" strokeWidth={2} />
              <span>{ch._sourceName || ch.name || `线路 ${ci + 1}`}</span>
              {ch._sourceName && ch.name && ch.name !== ch._sourceName && (
                <span className="ch-source"> · {ch.name}</span>
              )}
            </div>
            <div className="episode-grid">
              {ch.episodes?.map((ep, ei) => (
                <button
                  key={ei}
                  className={`ep-btn ${activeEp && ep.url === activeEp.url ? "active" : ""}`}
                  onClick={() => switchEp(ep)}
                >
                  {ep.title || `第${ei + 1}集`}
                </button>
              ))}
            </div>
          </div>
        ))}
        {(!detail?.channels || detail.channels.length === 0) && (
          <div className="no-episodes">
            <VideoIcon size={48} color="var(--text3)" strokeWidth={1.5} />
            <p>未找到播放资源</p>
          </div>
        )}
      </div>
    </div>
  );
}
