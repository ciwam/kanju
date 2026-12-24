import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import OfflinePlayer from "../components/OfflinePlayer";
import Cover from "../components/Cover";
import { PlayIcon, DownloadIcon } from "../components/icons";
import { api } from "../api";
import { mainTitleOf } from "../utils/mainTitle";
import {
  getAllDownloads,
  getDownload,
  putDownload,
  deleteDownload,
  getStorageEstimate,
  formatBytes,
} from "../utils/offlineDb";
import { subscribe, getState, exportDownload, pauseDownload, cancelDownload, resumeDownload } from "../utils/downloadManager";
import { logError } from "../utils/logger";
import { useToast } from "../components/ToastContext";

export default function Downloads() {
  const navigate = useNavigate();
  const toast = useToast();
  const [downloads, setDownloads] = useState([]);
  const [usage, setUsage] = useState({ usage: 0, quota: 0 });
  const [playingId, setPlayingId] = useState(null);
  const [exportingId, setExportingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [progressMap, setProgressMap] = useState({});

  const refreshStorage = useCallback(async () => {
    try {
      const est = await getStorageEstimate();
      setUsage(est);
    } catch (e) {
      logError("[Downloads] storage estimate error", e);
    }
  }, []);

  // Best-effort recovery of a missing cover for already-stored downloads.
  // The record carries a Douban subject id but no cover (the detail endpoint
  // previously failed to resolve one). Re-fetch the subject and backfill.
  // Deduped per subjectId: a title with many episodes (same subjectId) triggers
  // only ONE network call instead of N, which also avoids Douban rate-limiting.
  // recoveredRef guards against re-fetching the same subject on every progress
  // refresh.
  const downloadsRef = useRef([]);
  useEffect(() => {
    downloadsRef.current = downloads;
  }, [downloads]);

  const recoveredRef = useRef(new Set());
  const recoverCover = useCallback((d) => {
    if (!d || d.cover) return;
    const sid = String(d.subjectId || "");
    if (!/^\d+$/.test(sid)) return;
    if (recoveredRef.current.has(sid)) return;
    recoveredRef.current.add(sid);
    api
      .getDoubanSubject(sid)
      .then((res) => {
        const c = res && res.isSuccess && res.data && res.data.cover;
        if (!c) return;
        // persist every matching record, then reflect in the UI
        downloadsRef.current
          .filter((x) => x.subjectId === d.subjectId && !x.cover)
          .forEach((x) => putDownload({ ...x, cover: c }).catch(() => {}));
        setDownloads((prev) =>
          prev.map((x) =>
            x.subjectId === d.subjectId && !x.cover ? { ...x, cover: c } : x
          )
        );
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      const list = await getAllDownloads();
      const prog = {};
      // Recover orphaned records: a record left in `downloading`/`queued` with
      // no live in-memory progress means the download was interrupted (e.g. the
      // page was reloaded while it was running). Mark it as errored so it stops
      // hanging in the UI forever and the user can delete/retry it.
      const recoveries = [];
      for (const d of list) {
        const live = getState(d.id);
        if ((d.status === "downloading" || d.status === "queued") && !live) {
          d.status = "error";
          d.error =
            d.status === "queued"
              ? "下载已取消（页面刷新）"
              : "下载中断（页面刷新后丢失）";
          recoveries.push(putDownload({ ...d }));
        } else if (live && (live.status === "downloading" || live.status === "queued")) {
          prog[d.id] = live;
        }
      }
      if (recoveries.length) {
        await Promise.all(recoveries);
      }
      setDownloads(list);
      setProgressMap(prog);
      await refreshStorage();
      // best-effort: backfill covers for records stored without one
      for (const d of list) recoverCover(d);
    } catch (e) {
      logError("[Downloads] load error", e);
    } finally {
      setLoading(false);
    }
  }, [refreshStorage, recoverCover]);

  useEffect(() => {
    load();
  }, [load]);

  // Live progress: reflect in-flight downloads; refresh from DB on terminal.
  // When a brand-new record (queued / just-started) arrives, fetch its full
  // metadata (cover/title/etc.) from IndexedDB and add it to the list so the
  // downloads page can show pending items immediately.
  useEffect(() => {
    const unsub = subscribe((id, snap) => {
      if (snap.status === "deleted") {
        setDownloads((prev) => prev.filter((d) => d.id !== id));
        setProgressMap((prev) => {
          const n = { ...prev };
          delete n[id];
          return n;
        });
        return;
      }
      setDownloads((prev) => {
        if (!prev.some((d) => d.id === id)) {
          getDownload(id).then((rec) => {
            if (rec) {
              setDownloads((p) =>
                p.some((x) => x.id === id) ? p : [...p, rec]
              );
              recoverCover(rec);
            }
          });
        }
        return prev;
      });
      setProgressMap((prev) => ({ ...prev, [id]: snap }));
      if (snap.status === "completed" || snap.status === "error") {
        load();
      }
    });
    return unsub;
  }, [load, recoverCover]);

  async function handleDelete(id) {
    await deleteDownload(id);
    if (playingId === id) setPlayingId(null);
    load();
    toast("已删除");
  }

  // Pause / resume / cancel for in-progress (and paused) downloads.
  function handlePause(id) {
    pauseDownload(id);
  }
  async function handleResume(id) {
    await resumeDownload(id);
  }
  async function handleCancel(id) {
    if (!window.confirm("确定取消该下载？已下载的分片将被删除。")) return;
    await cancelDownload(id);
    refreshStorage();
    toast("已取消下载");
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
    toast("已清空全部下载");
  }

  async function handleExport(ep) {
    setExportingId(ep.id);
    try {
      await exportDownload(ep.id);
      toast("导出成功");
    } catch (e) {
      logError("[Downloads] export error", e);
      toast("导出失败：" + (e.message || e));
    } finally {
      setExportingId(null);
    }
  }

  // group flat download records by movie; total size is derived below
  const groups = useMemo(() => {
    const map = new Map();
    for (const d of downloads) {
      const key = `${d.subjectId || ""}::${d.title}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          // 展示用中文主名（存量记录可能存的是「中文名 外文原名」拼接）
          title: mainTitleOf(d.title),
          cover: d.cover,
          subjectId: d.subjectId,
          episodes: [],
        });
      }
      map.get(key).episodes.push(d);
    }
    for (const g of map.values()) {
      g.episodes.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    }
    return [...map.values()];
  }, [downloads]);

  const totalSize = useMemo(
    () => downloads.reduce((s, d) => s + (d.sizeBytes || 0), 0),
    [downloads]
  );

  if (loading) {
    return (
      <div className="page">
        <div className="loading">加载中...</div>
      </div>
    );
  }

  const totalEpisodes = downloads.length;

  return (
    <div className="page downloads-page">
      <div className="downloads-head page-hero">
        <h1 className="dp-title">下载</h1>
        <div className="dp-stats">
          <span>{totalEpisodes} 个离线视频</span>
          <span className="dp-sep">·</span>
          <span>已用 {formatBytes(totalSize)}</span>
          {usage.quota > 0 && (
            <>
              <span className="dp-sep">·</span>
              <span>可用 {formatBytes(Math.max(0, usage.quota - usage.usage))}</span>
            </>
          )}
        </div>
        {totalEpisodes > 0 && (
          <button className="dp-clear" onClick={handleClearAll}>
            清空全部
          </button>
        )}
      </div>

      {groups.length === 0 ? (
        <div className="empty-state">
          <span className="empty-ico"><DownloadIcon size={30} strokeWidth={1.5} /></span>
          <p className="empty-main">还没有离线下载</p>
          <p className="empty-sub">播放时选「边下边播」，影片会缓存到这里离线观看</p>
          <button className="empty-cta" onClick={() => navigate("/")}>
            去首页找影片
          </button>
        </div>
      ) : (
        <div className="dp-groups">
          {groups.map((g) => (
            <div key={g.key} className="dp-group">
              <div className="dp-group-head">
                <div className="dp-cover">
                  <Cover src={g.cover} title={g.title} phClass="dp-cover-ph" />
                </div>
                <div className="dp-group-info">
                  <h3 className="dp-group-title">{g.title || "未命名影片"}</h3>
                  <span className="dp-group-count">{g.episodes.length} 集</span>
                </div>
              </div>
              <div className="dp-ep-list">
                {g.episodes.map((ep) => {
                  const prog = progressMap[ep.id];
                  const status = prog ? prog.status : ep.status;
                  if (status === "downloading" || status === "paused") {
                    const tot =
                      (prog && prog.totalSegments) || ep.totalSegments || 0;
                    const done =
                      (prog && prog.downloadedSegments) || ep.downloadedSegments || 0;
                    const pct = tot ? Math.round((done / tot) * 100) : 0;
                    const isPaused = status === "paused";
                    return (
                      <div key={ep.id} className={`dp-ep ${isPaused ? "paused" : "downloading"}`}>
                        <div className="dp-ep-meta">
                          <span className="dp-ep-title">{ep.episodeTitle || ep.id}</span>
                          <span className="dp-ep-pct">{pct}%</span>
                        </div>
                        <div className="dp-progress">
                          <div
                            className={`dp-progress-bar${isPaused ? " paused" : ""}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="dp-ep-actions">
                          <span className={`dp-ep-status${isPaused ? " paused" : ""}`}>
                            {isPaused ? "已暂停" : "下载中…"}
                          </span>
                          {isPaused ? (
                            <button className="dp-ep-btn" onClick={() => handleResume(ep.id)}>
                              继续
                            </button>
                          ) : (
                            <button className="dp-ep-btn" onClick={() => handlePause(ep.id)}>
                              暂停
                            </button>
                          )}
                          <button className="dp-ep-btn danger" onClick={() => handleCancel(ep.id)}>
                            取消
                          </button>
                        </div>
                      </div>
                    );
                  }
                  if (status === "queued") {
                    return (
                      <div key={ep.id} className="dp-ep queued">
                        <span className="dp-ep-title">{ep.episodeTitle || ep.id}</span>
                        <span className="dp-ep-status queued">排队中…</span>
                        <button className="dp-ep-del" onClick={() => handleDelete(ep.id)}>
                          取消
                        </button>
                      </div>
                    );
                  }
                  if (status === "error") {
                    return (
                      <div key={ep.id} className="dp-ep error">
                        <span className="dp-ep-title">{ep.episodeTitle || ep.id}</span>
                        <span className="dp-ep-err">{ep.error || prog?.error || "下载失败"}</span>
                        <button className="dp-ep-del" onClick={() => handleDelete(ep.id)}>
                          删除
                        </button>
                      </div>
                    );
                  }
                  return (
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
                        className="dp-ep-export"
                        disabled={exportingId === ep.id}
                        onClick={() => handleExport(ep)}
                        title="导出为视频文件"
                      >
                        {exportingId === ep.id ? "导出中…" : "导出"}
                      </button>
                      <button
                        className="dp-ep-del"
                        onClick={() => handleDelete(ep.id)}
                        title="删除"
                      >
                        删除
                      </button>
                    </div>
                  );
                })}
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
