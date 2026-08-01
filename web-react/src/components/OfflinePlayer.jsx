import { useState, useEffect, useRef } from "react";
import { getDownload, getSegment } from "../utils/offlineDb";
import { createHlsConfig } from "../hlsConfig";
import { VideoIcon } from "./icons";

// Custom hls.js loader that serves playlist/segment/key/map from IndexedDB
// using the `kanju://<id>/<kind>` virtual scheme written during download.
// This is what makes offline playback possible with no network.
class OfflineLoader {
  constructor() {
    this._aborted = false;
  }

  async _resolve(url) {
    const m = url.match(/^kanju:\/\/([^/]+)\/(manifest|key|map|seg\/(.+))$/);
    if (!m) throw new Error("非法离线地址: " + url);
    const id = decodeURIComponent(m[1]);
    const kind = m[2];
    if (kind === "manifest") {
      const rec = await getDownload(id);
      if (!rec || !rec.localPlaylist) throw new Error("离线清单缺失");
      return { data: rec.localPlaylist, text: true };
    }
    const segKey = kind === "key" ? "key" : kind === "map" ? "map" : m[3];
    const blob = await getSegment(id, segKey);
    if (!blob) throw new Error("离线分片缺失: " + segKey);
    const buf = await blob.arrayBuffer();
    return { data: buf, text: false };
  }

  load(context, _config, callbacks) {
    const url = context.url;
    this._aborted = false;
    this._resolve(url)
      .then(({ data, text }) => {
        if (this._aborted) return;
        const now = performance.now();
        callbacks.onSuccess(
          { url, data },
          { trequest: now, tload: now, tparsed: now, loaded: text ? data.length : data.byteLength, total: text ? data.length : data.byteLength }
        );
      })
      .catch((err) => {
        if (this._aborted) return;
        callbacks.onError({ code: 0, text: err.message || String(err) }, { trequest: performance.now(), tload: performance.now() });
      });
  }

  abort() {
    this._aborted = true;
  }

  destroy() {
    this._aborted = true;
  }
}

export default function OfflinePlayer({ downloadId }) {
  const containerRef = useRef(null);
  const dpRef = useRef(null);
  const objectUrlRef = useRef(null);
  const [state, setState] = useState({ loading: true, error: "" });

  useEffect(() => {
    let cancelled = false;
    async function init() {
      const rec = await getDownload(downloadId);
      if (!rec) {
        setState({ loading: false, error: "下载记录不存在" });
        return;
      }
      if (rec.status !== "completed") {
        setState({ loading: false, error: "该集尚未下载完成" });
        return;
      }
      const container = containerRef.current;
      if (!container) return;

      import("dplayer")
        .then(({ default: DPlayer }) => {
          if (cancelled) return;
          if (dpRef.current) {
            dpRef.current.destroy();
            dpRef.current = null;
          }
          container.replaceChildren();

          if (rec.type === "file") {
            getSegment(downloadId, "file").then((blob) => {
              if (cancelled || !blob) {
                setState({ loading: false, error: "离线文件缺失" });
                return;
              }
              const url = URL.createObjectURL(blob);
              objectUrlRef.current = url;
              dpRef.current = new DPlayer({
                container,
                video: { url, type: "auto" },
                autoplay: true,
              });
              setState({ loading: false, error: "" });
            });
            return;
          }

          // HLS offline
          import("hls.js").then(({ default: Hls }) => {
            if (cancelled) return;
            const manifestUrl = `kanju://${encodeURIComponent(downloadId)}/manifest`;
            const hlsConfig = createHlsConfig();
            hlsConfig.loader = OfflineLoader;
            const hls = new Hls(hlsConfig);
            dpRef.current = new DPlayer({
              container,
              video: { url: manifestUrl, type: "customHls" },
              customType: {
                customHls: function (video) {
                  hls.loadSource(manifestUrl);
                  hls.attachMedia(video);
                  hls.on(Hls.Events.MANIFEST_PARSED, () => {
                    video.play().catch(() => {});
                  });
                  hls.on(Hls.Events.ERROR, (e, data) => {
                    if (data && data.fatal) {
                      setState({ loading: false, error: "离线播放出错: " + data.details });
                    }
                  });
                },
              },
              autoplay: true,
            });
            setState({ loading: false, error: "" });
          });
        })
        .catch((e) => {
          setState({ loading: false, error: "播放器加载失败: " + e.message });
        });
    }
    init();
    return () => {
      cancelled = true;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
      if (dpRef.current) {
        dpRef.current.destroy();
        dpRef.current = null;
      }
    };
  }, [downloadId]);

  if (state.loading) {
    return (
      <div className="offline-player">
        <div className="player-loading">加载离线视频…</div>
      </div>
    );
  }
  if (state.error) {
    return (
      <div className="offline-player">
        <div className="player-empty">
          <VideoIcon size={32} color="var(--text3)" strokeWidth={1.5} />
          <p>{state.error}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="offline-player">
      <div ref={containerRef} className="detail-dplayer" />
    </div>
  );
}
