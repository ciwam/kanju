import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import OfflinePlayer from "../components/OfflinePlayer";
import { VideoIcon, PlayIcon, DownloadIcon } from "../components/icons";
import {
  getAllDownloads,
  deleteDownload,
  getStorageEstimate,
  formatBytes,
} from "../utils/offlineDb";
import { logError } from "../utils/logger";

export default function Downloads() {
  const navigate = useNavigate();
  const [groups, setGroups] = useState([]);
  const [usage, setUsage] = useState({ usage: 0, quota: 0 });
  const [totalSize, setTotalSize] = useState(0);
  const [playingId, setPlayingId] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const list = await getAllDownloads();
      const map = new Map();
      let size = 0;
      for (const d of list) {
        size += d.sizeBytes || 0;
        const key = `${d.subjectId || ""}::${d.title}`;
        if (!map.has(key)) {
          map.set(key, {
            key,
            title: d.title,
            cover: d.cover,
            subjectId: d.subjectId,
            episodes: [],
          });
        }
        map.get(key).episodes.push(d);
      }
      setGroups([...map.values()]);
      setTotalSize(size);
      const est = await getStorageEstimate();
      setUsage(est);
    } catch (e) {
      logError("[Downloads] load error", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleDelete(id) {
    await deleteDownload(id);
    if (playingId === id) setPlayingId(null);
    load();
  }

  async function handleClearAll() {
    // eslint-disable-next-line no-alert
    if (!window.confirm("确定清空全部离线下载？此操作不可恢复。")) return;
    const list = await getAllDownloads();
    for (const d of list) {
      // eslint-disable-next-line no-await-in-loop
      await deleteDownload(d.id);
    }
    setPlayingId(null);
    load();
  }

  if (loading) {
    return (
      <div className="page">
        <div className="loading">加载中...</div>
      </div>
    );
  }

  const totalEpisodes = groups.reduce((n, g) => n + g.episodes.length, 0);

  return (
    <div className="page downloads-page">
      <div className="downloads-head">
        <h1 className="dp-title">我的下载</h1>
        <div className="dp-stats">
          <span>{totalEpisodes} 个离线视频</span>
          <span>· 已用 {formatBytes(totalSize)}</span>
          {usage.quota > 0 && (
            <span>· 可用 {formatBytes(Math.max(0, usage.quota - usage.usage))}</span>
          )}
        </div>
        {totalEpisodes > 0 && (
          <button className="dp-clear" onClick={handleClearAll}>
            清空全部
          </button>
        )}
      </div>

      {groups.length === 0 ? (
        <div className="dp-empty">
          <DownloadIcon size={48} color="var(--text3)" strokeWidth={1.5} />
          <p>还没有离线下载</p>
          <button className="search-btn" onClick={() => navigate("/")}>
            去首页找影片
          </button>
        </div>
      ) : (
        <div className="dp-groups">
          {groups.map((g) => (
            <div key={g.key} className="dp-group">
              <div className="dp-group-head">
                {g.cover ? (
                  <img src={g.cover} className="dp-cover" alt={g.title} />
                ) : (
                  <div className="dp-cover placeholder">
                    <VideoIcon size={28} color="var(--text3)" strokeWidth={1.5} />
                  </div>
                )}
                <div className="dp-group-info">
                  <h3 className="dp-group-title">{g.title || "未命名影片"}</h3>
                  <span className="dp-group-count">{g.episodes.length} 集</span>
                </div>
              </div>
              <div className="dp-ep-list">
                {g.episodes.map((ep) => (
                  <div key={ep.id} className="dp-ep">
                    <button
                      className="dp-ep-play"
                      onClick={() => setPlayingId(ep.id)}
                      title="离线播放"
                    >
                      <PlayIcon size={16} />
                      <span>{ep.episodeTitle || ep.id}</span>
                    </button>
                    <span className="dp-ep-size">{formatBytes(ep.sizeBytes)}</span>
                    <button
                      className="dp-ep-del"
                      onClick={() => handleDelete(ep.id)}
                      title="删除"
                    >
                      删除
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {playingId && (
        <div className="dp-player-modal" onClick={() => setPlayingId(null)}>
          <div className="dp-player-inner" onClick={(e) => e.stopPropagation()}>
            <button className="dp-player-close" onClick={() => setPlayingId(null)}>
              关闭
            </button>
            <OfflinePlayer downloadId={playingId} />
          </div>
        </div>
      )}
    </div>
  );
}
