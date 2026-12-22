import { useState, useEffect, useRef } from "react";
import { getDownload, getSegment, formatBytes, assembleFileBlob } from "../utils/offlineDb";
import { createHlsConfig, optimizeVideoElement } from "../hlsConfig";
import { subscribe } from "../utils/downloadManager";
import { installMobileTapGesture } from "../utils/playerGesture";
import { installFullscreenFallback } from "../utils/fullscreenFallback";
import { useOrientationFullscreen } from "../hooks/useOrientationFullscreen";
import { VideoIcon, PlayIcon } from "./icons";
import { logInfo, logWarn, logError } from "../utils/logger";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ===== 调试日志（release 仅保留 error） =====
const OP_TAG = "[OfflinePlayer]";
const opLog = (...a) => logInfo(OP_TAG, ...a);
const opWarn = (...a) => logWarn(OP_TAG, ...a);
const opErr = (...a) => logError(OP_TAG, ...a);

// Returns true once the progressive-playback Service Worker is active and
// controlling this page. Without it (non-secure contexts such as http on a LAN
// IP) we fall back to "download the whole file, then play".
async function swReady() {
  if (!("serviceWorker" in navigator)) {
    opLog("swReady: 浏览器不支持 SW → useStream=false（直链走下完再播降级）");
    return false;
  }
  try {
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((res) => setTimeout(res, 3000)),
    ]);
    if (navigator.serviceWorker.controller) {
      opLog("swReady: SW 已接管页面 → useStream=true（可边下边播）");
      return true;
    }
    // SW installed but this page not yet controlled — wait for it to claim us.
    opLog("swReady: SW 已注册但未接管本页，等待 controllerchange…");
    return await new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), 4000);
      const onC = () => {
        clearTimeout(t);
        navigator.serviceWorker.removeEventListener("controllerchange", onC);
        resolve(true);
      };
      navigator.serviceWorker.addEventListener("controllerchange", onC);
    });
  } catch {
    opLog("swReady: 异常 → useStream=false");
    return false;
  }
}

// Custom hls.js loader that serves playlist/segment/key/map from IndexedDB via
// the `kanju://<id>/<kind>` virtual scheme written during download, and polls
// for not-yet-downloaded segments (progressive playback). Its class body is
// defined inline inside `start()` (closing over `downloadId`) because hls.js
// instantiates the loader with `new config.loader(config)` — it expects a
// CLASS, not an instance, so we cannot pass `new OfflineLoader(downloadId)`.

export default function OfflinePlayer({ downloadId, startPos = 0, onEnded, onProgress }) {
  const containerRef = useRef(null);
  const gestureCleanupRef = useRef(null);
  const fsFallbackCleanupRef = useRef(null);
  const dpInstanceRef = useRef(null); // 组件级引用：横屏全屏 hook 读取播放器状态
  // 移动端横屏自动 CSS 全屏（与在线播放器一致的行为）
  useOrientationFullscreen(dpInstanceRef);
  const objectUrlRef = useRef(null);
  const [state, setState] = useState({ loading: true, error: "" });
  const [cache, setCache] = useState(null); // { status, downloaded, total }

  // 周期进度上报（父组件用于写入观看历史）：每 15s 用当前 video 的
  // 实际播放位置回调一次 onProgress({ currentTime, duration })。播放器
  // 实例/视频元素由本组件持有，父组件无法直接读取，故必须经此回调。
  // 回调经 ref 间接调用：父组件常以普通函数传入（每次渲染新身份），
  // 若直接放进依赖数组会导致 15s 定时器随父渲染反复重启、清理分支用旧闭包。
  const onProgressRef = useRef(onProgress);
  useEffect(() => {
    onProgressRef.current = onProgress;
  }, [onProgress]);

  useEffect(() => {
    const report = () => {
      const video = containerRef.current?.querySelector("video");
      if (!video) return;
      onProgressRef.current?.({
        currentTime: video.currentTime || 0,
        duration: video.duration || 0,
      });
    };
    const timer = setInterval(report, 15000);
    // 卸载时（切换选集/离开页面）补一次最终进度，避免周期上报漏掉尾部
    return () => {
      clearInterval(timer);
      report();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let dp = null;
    let hls = null;
    let objectUrl = null;
    // 加载动画的结束信号：video 真正开始播放（playing 事件）。
    // 此前在播放器创建完就结束动画，但边下边播下载慢时视频尚未起播，
    // 表现为"动画结束 → 黑屏等待"。
    let startedPlaying = false;
    let stallTimeout = null;
    const videoCleanups = [];

    function cleanup() {
      if (stallTimeout) {
        clearTimeout(stallTimeout);
        stallTimeout = null;
      }
      videoCleanups.forEach((fn) => {
        try {
          fn();
        } catch (e) {}
      });
      videoCleanups.length = 0;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
      if (dp) {
        try {
          dp.destroy();
        } catch (e) {}
        dp = null;
        dpInstanceRef.current = null;
      }
      if (hls) {
        try {
          hls.destroy();
        } catch (e) {}
        hls = null;
      }
    }

    // 挂载播放结束信号：playing 事件（真正开始播放）关闭加载动画；
    // error 事件（如 mp4 元数据缺失/下载源异常）立即结束动画并提示；
    // 兜底超时防止下载极慢时无限转圈。
    function attachPlayingListener(player) {
      const video = player && player.video;
      if (!video) return;
      // 与在线播放器（useDPlayer）保持一致：补齐 playsinline/X5 等
      // 移动端内核属性。DPlayer 模板自带 playsinline，但 X5 属性
      // （微信/QQ 内核防强制全屏接管）只能在这里补。
      optimizeVideoElement(video);
      const onPlaying = () => {
        if (cancelled) return;
        if (!startedPlaying) {
          startedPlaying = true;
          opLog("video playing → 结束加载动画");
          setState({ loading: false, error: "", autoplayBlocked: false });
        }
      };
      const onVideoError = () => {
        if (cancelled || startedPlaying) return;
        opWarn("video error 事件 → 结束加载动画并提示");
        setState({ loading: false, error: "视频加载失败，请切换其他播放方式" });
      };
      video.addEventListener("playing", onPlaying);
      video.addEventListener("error", onVideoError);
      videoCleanups.push(() => {
        video.removeEventListener("playing", onPlaying);
        video.removeEventListener("error", onVideoError);
      });
      if (!stallTimeout) {
        stallTimeout = setTimeout(() => {
          // 已进入「点击播放」态（自动播放被拒）时不覆盖该提示
          if (cancelled || startedPlaying) return;
          setState((prev) => {
            if (prev.autoplayBlocked) return prev;
            opWarn("长时间未开始播放（下载过慢或源异常）→ 结束动画并提示");
            return { loading: false, error: "播放源加载缓慢，请切换在线播放或稍后重试" };
          });
        }, 120000);
      }
    }

    function applyStartPos(video) {
      if (startPos > 0 && isFinite(startPos)) {
        try {
          video.currentTime = startPos;
        } catch (e) {}
      }
    }

    // Wait until the download record is in a playable state (or give up).
    // `useStream` = the progressive-playback Service Worker is controlling the
    // page, so a direct file can start as soon as the first chunks land.
    async function waitReady(useStream) {
      opLog("waitReady: 开始 downloadId=", downloadId, "useStream=", useStream);
      for (let i = 0; i < 80; i++) {
        if (cancelled) return null;
        const rec = await getDownload(downloadId);
        if (!rec) {
          if (i === 0) opLog("waitReady: getDownload 返回 null（记录不存在），继续轮询…");
          await sleep(300);
          continue;
        }
        opLog(
          "waitReady: 命中记录 i=",
          i,
          "status=",
          rec.status,
          "type=",
          rec.type,
          "sizeBytes=",
          rec.sizeBytes,
          "totalBytes=",
          rec.totalBytes,
          "hasLocalPlaylist=",
          !!rec.localPlaylist,
          "totalSegments=",
          rec.totalSegments
        );
        if (rec.status === "error") return rec;
        if (rec.type === "file") {
          // With the SW streaming proxy we can begin as soon as some bytes are
          // on disk; otherwise a direct file can only play once fully downloaded.
          if (rec.status === "completed") return rec;
          if (useStream && rec.sizeBytes > 0) return rec;
        } else if (rec.localPlaylist) {
          // HLS: manifest exists → we can start and wait for missing segments.
          return rec;
        }
        await sleep(400);
      }
      opLog("waitReady: 80 次轮询后仍未就绪 → 返回 null（将显示超时）");
      return null;
    }

    async function start() {
      opLog("start: downloadId=", downloadId, "startPos=", startPos);
      const useStream = await swReady();
      const rec = await waitReady(useStream);
      opLog("start: waitReady 返回 rec=", rec ? { status: rec.status, type: rec.type } : null);
      // 选集播放完毕回调：仅当父组件显式传入 onEnded 时触发（边下边播自动删除等）。
      const handleEnded = () => {
        if (cancelled) return;
        opLog("handleEnded: 选集播放完毕，触发 onEnded");
        // 播放完成时上报最终进度，避免周期上报（15s）漏掉结尾几秒
        if (onProgress) {
          const video = dp && dp.video;
          if (video) {
            onProgress({
              currentTime: video.currentTime || 0,
              duration: video.duration || 0,
            });
          }
        }
        onEnded && onEnded();
      };
      if (cancelled) return;
      if (!rec) {
        opLog("start: rec 为 null → 显示超时");
        setState({ loading: false, error: "缓存准备超时，请稍后重试" });
        return;
      }
      if (rec.status === "error") {
        setState({ loading: false, error: rec.error || "下载失败" });
        return;
      }
      const container = containerRef.current;
      if (!container) {
        opErr("start: containerRef.current 为 null（不应发生，container 应常驻）");
        return;
      }

      import("dplayer")
        .then(({ default: DPlayer }) => {
          if (cancelled) return;
          if (dp) {
            try {
              dp.destroy();
            } catch (e) {}
            dp = null;
            dpInstanceRef.current = null;
          }
          container.replaceChildren();
          // 移动端统一手势：双击=播放/暂停，单击=控制栏显隐（惰性读 dp，
          // 对下面三种 DPlayer 创建路径统一生效）
          if (gestureCleanupRef.current) gestureCleanupRef.current();
          gestureCleanupRef.current = installMobileTapGesture(container, () => dp);
          fsFallbackCleanupRef.current = installFullscreenFallback(container, () => dp);
          opLog("start: DPlayer 模块已加载，rec.type=", rec.type, "useStream=", useStream);

          if (rec.type === "file") {
            const apply = () => {
              if (dp && dp.video) applyStartPos(dp.video);
            };
            if (useStream) {
              // Progressive playback: the SW serves the partially-downloaded
              // file via HTTP Range, so the browser decodes the prefix and
              // keeps requesting more as the download progresses.
              opLog("file 分支: 走 SW 流式地址 /__kanju_local__/", encodeURIComponent(downloadId));
              dp = new DPlayer({
                container,
                video: { url: "/__kanju_local__/" + encodeURIComponent(downloadId), type: "auto" },
                autoplay: true,
              });
              dpInstanceRef.current = dp;
              dp.on("ended", handleEnded);
              apply();
              attachPlayingListener(dp);
              return;
            }
            // Fallback (no SW): play only once the whole file is downloaded.
            opLog("file 分支: 无 SW，降级 blob 播放（需已下载完成）");
            assembleFileBlob(downloadId).then((blob) => {
              opLog("file 分支: assembleFileBlob 结果 size=", blob ? blob.size : null);
              if (cancelled || !blob) {
                setState({ loading: false, error: "离线文件缺失" });
                return;
              }
              const url = URL.createObjectURL(blob);
              objectUrl = url;
              objectUrlRef.current = url;
              dp = new DPlayer({
                container,
                video: { url, type: "auto" },
                autoplay: true,
              });
              dpInstanceRef.current = dp;
              dp.on("ended", handleEnded);
              apply();
              attachPlayingListener(dp);
            });
            return;
          }

          // HLS offline (progressive-capable)
          import("hls.js").then(({ default: Hls }) => {
            if (cancelled) return;
            // 旧 iOS（<17）/不支持 MSE 的浏览器上 hls.js 无法工作（在线播放器
            // 有 native HLS 回退，但离线清单是 kanju:// 虚拟地址，原生 HLS
            // 无法识别），必须给出明确提示而非晦涩的 hls 内部错误。
            if (!Hls.isSupported()) {
              opErr("Hls.isSupported()=false，浏览器不支持 MSE，无法离线播放 HLS");
              setState({
                loading: false,
                error: "当前浏览器不支持离线 HLS 播放（iOS 需 17 及以上），请使用在线播放或更新系统",
              });
              return;
            }
            const manifestUrl = `kanju://${encodeURIComponent(downloadId)}/manifest`;
            const hlsConfig = createHlsConfig();
            // Offline: the loader manages waiting for not-yet-downloaded
            // segments, so disable hls.js's own load timeouts.
            hlsConfig.fragLoadingTimeOut = 0;
            hlsConfig.manifestLoadingTimeOut = 0;
            // hls.js 以 `new config.loader(config)` 方式实例化加载器，必须传类而非实例。
            // 用闭包把 downloadId 捕获进类体，避免依赖构造参数。
            class HlsOfflineLoader {
              constructor() {
                this._aborted = false;
                // hls.js 分片加载器会做 `frag.stats = loader.stats`（引用，dist/hls.js:6418），
                // 且 _abandonRulesCheck / 缓冲逻辑会读 frag.stats.loading.parsing.buffering。
                // 必须提供完整 LoadStats 结构（见 dist/hls.js:1303 LoadStats），否则读 .loading 崩。
                // onSuccess 的第三参 stats 也用这个对象，保证清单与分片路径一致。
                this.stats = {
                  aborted: false,
                  loaded: 0,
                  retry: 0,
                  total: 0,
                  chunkCount: 0,
                  bwEstimate: 0,
                  loading: { start: 0, first: 0, end: 0 },
                  parsing: { start: 0, end: 0 },
                  buffering: { start: 0, first: 0, end: 0 },
                };
              }
              async _waitSegment(key) {
                const deadline = Date.now() + 10 * 60 * 1000; // 10 min ceiling
                const t0 = Date.now();
                let iter = 0;
                opLog("loader._waitSegment 开始 key=", key, "downloadId=", downloadId);
                while (Date.now() < deadline) {
                  if (this._aborted) {
                    opWarn("loader._waitSegment 已 abort key=", key);
                    throw new Error("aborted");
                  }
                  const blob = await getSegment(downloadId, key);
                  if (blob) {
                    opLog("loader._waitSegment 命中 key=", key, "bytes=", blob.size, "耗时(s)=", ((Date.now() - t0) / 1000).toFixed(1));
                    return blob;
                  }
                  const r = await getDownload(downloadId);
                  if (!r || r.status === "error" || r.status === "deleted") {
                    opErr("loader._waitSegment 终止：下载状态=", r && r.status, "key=", key);
                    throw new Error("下载已停止或失败");
                  }
                  if (r.status === "paused") {
                    // 下载被用户暂停：不再空转轮询 10 分钟（画面静默卡死
                    // 且持续耗电），立即上抛让 UI 显示暂停原因，恢复下载
                    // 后用户重新点播即可。
                    opWarn("loader._waitSegment 下载已暂停 key=", key);
                    throw new Error("下载已暂停，恢复下载后重新播放");
                  }
                  iter++;
                  if (iter % 20 === 0) {
                    opLog("loader._waitSegment 轮询中 key=", key, "已等待(s)=", ((Date.now() - t0) / 1000).toFixed(1), "下载状态=", r.status, "sizeBytes=", r.sizeBytes);
                  }
                  await sleep(300);
                }
                opErr("loader._waitSegment 超时(10min) key=", key);
                throw new Error("等待分片超时");
              }
              async _resolve(url) {
                const m = url.match(/^kanju:\/\/([^/]+)\/(manifest|key|map|seg\/(.+))$/);
                if (!m) {
                  opErr("loader._resolve 非法地址:", url);
                  throw new Error("非法离线地址: " + url);
                }
                const id = decodeURIComponent(m[1]);
                const kind = m[2];
                opLog("loader._resolve kind=", kind, "id=", id);
                if (kind === "manifest") {
                  const r = await getDownload(id);
                  opLog("loader._resolve manifest: rec?", !!r, "localPlaylistLen=", r && r.localPlaylist ? r.localPlaylist.length : 0);
                  if (!r || !r.localPlaylist) {
                    opErr("loader._resolve 离线清单缺失 id=", id);
                    throw new Error("离线清单缺失");
                  }
                  return { data: r.localPlaylist, text: true };
                }
                const segKey = kind === "key" ? "key" : kind === "map" ? "map" : m[3];
                opLog("loader._resolve segKey=", segKey);
                const blob = await this._waitSegment(segKey);
                const buf = await blob.arrayBuffer();
                return { data: buf, text: false };
              }
              load(context, _config, callbacks) {
                const url = context.url;
                this._aborted = false;
                const now = performance.now();
                this.stats.aborted = false;
                this.stats.trequest = now;
                this.stats.loading.start = now;
                this.stats.loading.first = now;
                opLog("loader.load 请求 url=", url, "context.type=", context.type);
                this._resolve(url)
                  .then(({ data, text }) => {
                    if (this._aborted) return;
                    const size = text ? data.length : data.byteLength;
                    const t = performance.now();
                    opLog("loader.load 成功 url=", url, "bytes=", size);
                    // 更新 loader.stats（frag.stats = loader.stats 引用，供 _abandonRulesCheck 等读取）
                    this.stats.loading.end = t;
                    this.stats.tfirst = t;
                    this.stats.tload = t;
                    this.stats.tparsed = t;
                    this.stats.loaded = size;
                    this.stats.total = size;
                    this.stats.chunkCount = 1;
                    this.stats.parsing.start = t;
                    this.stats.parsing.end = t;
                    this.stats.buffering.start = t;
                    this.stats.buffering.end = t;
                    // 关键：必须把 hls.js 传入的 context 原样回传为 onSuccess 第三参，
                    // 否则 playlist-loader 内 `resetInternalLoader(context.type)` / `getInternalLoader(context)`
                    // 读到 context=undefined 会抛 "Cannot read properties of undefined (reading 'type')"。
                    // stats 用 this.stats（含完整 loading/parsing/buffering），hls.js 还会写 stats.parsing.start 等。
                    callbacks.onSuccess(
                      { url, data },
                      this.stats,
                      context,
                      null
                    );
                  })
                  .catch((err) => {
                    if (this._aborted) return;
                    opErr("loader.load 失败 url=", url, "err=", err.message);
                    this.stats.aborted = true;
                    callbacks.onError(
                      { url, data: null, code: 0, text: err.message || String(err) },
                      context,
                      null,
                      this.stats
                    );
                  });
              }
              abort() {
                this._aborted = true;
              }
              destroy() {
                this._aborted = true;
              }
            }
            hlsConfig.loader = HlsOfflineLoader;
            hls = new Hls(hlsConfig);
            opLog("hls 实例已创建，loader 已绑定；准备创建 DPlayer 并手动 attachMedia");
            try {
              dp = new DPlayer({
                container,
                // DPlayer 构造时无条件执行 `video.src = url`；url 留空避免把 kanju:// 当
                // 真实地址 GET。注意：实测 DPlayer 的 customType 回调未被触发，因此不再
                // 依赖它，改为下方手动 hls.attachMedia(dp.video) 接管 <video> 播放。
                video: { url: "", type: "customHls" },
                autoplay: true,
              });
              dpInstanceRef.current = dp;
              dp.on("ended", handleEnded);
              opLog("DPlayer 已创建，手动 hls.attachMedia(dp.video)…");
              hls.loadSource(manifestUrl);
              hls.attachMedia(dp.video);
              attachPlayingListener(dp);
              opLog("hls.loadSource + attachMedia(dp.video) 完成");
            } catch (e) {
              opErr("DPlayer/hls 设置抛错:", e);
              setState({ loading: false, error: "播放器初始化失败: " + e.message });
              return;
            }
            hls.on(Hls.Events.MANIFEST_PARSED, (e, data) => {
              opLog(
                "hls MANIFEST_PARSED: levels=",
                data && data.levels ? data.levels.length : 0,
                "第一档=",
                data && data.levels && data.levels[0] ? { height: data.levels[0].height, bitrate: data.levels[0].bitrate } : null
              );
              if (dp && dp.video) applyStartPos(dp.video);
              if (dp && dp.video) {
                dp.video.play().catch(() => {
                  // 自动播放被拒（Android Chrome 对无手势/手势过期的
                  // unmuted 播放会拒绝）：转圈会一直转到 120s 超时。
                  // 结束动画并进入「点击播放」态，用户点一下即带手势播放。
                  opWarn("video.play 被拒绝（自动播放策略）→ 等待用户手势");
                  setState({ loading: false, error: "", autoplayBlocked: true });
                });
              }
            });
            hls.on(Hls.Events.LEVEL_LOADED, (e, data) => {
              opLog("hls LEVEL_LOADED:", data && data.details ? data.details.type : "?", "分片数=", data && data.details ? (data.details.fragments || []).length : 0);
            });
            hls.on(Hls.Events.FRAG_LOADED, (e, data) => {
              opLog("hls FRAG_LOADED sn=", data && data.frag ? data.frag.sn : "?", "url=", data && data.frag ? data.frag.url : "?");
            });
            hls.on(Hls.Events.ERROR, (e, data) => {
              opErr("hls ERROR:", "type=", data && data.type, "details=", data && data.details, "fatal=", data && data.fatal, "response=", data && data.response);
              if (data && data.fatal) {
                if (stallTimeout) {
                  clearTimeout(stallTimeout);
                  stallTimeout = null;
                }
                setState({ loading: false, error: "离线播放出错: " + data.details });
              }
            });
            // 动画不再在此结束：等 video 的 playing 事件（见 attachPlayingListener）。
          });
        })
        .catch((e) => {
          opErr("播放器/hls 模块加载失败:", e);
          setState({ loading: false, error: "播放器加载失败: " + e.message });
        });
    }

    start();

    const unsub = subscribe((id, snap) => {
      if (id === downloadId) {
        setCache({
          status: snap.status,
          type: snap.type,
          downloaded: snap.downloadedSegments,
          total: snap.totalSegments,
          sizeBytes: snap.sizeBytes,
          totalBytes: snap.totalBytes,
        });
      }
    });

    return () => {
      cancelled = true;
      if (unsub) unsub();
      if (gestureCleanupRef.current) {
        gestureCleanupRef.current();
        gestureCleanupRef.current = null;
      }
      if (fsFallbackCleanupRef.current) {
        fsFallbackCleanupRef.current();
        fsFallbackCleanupRef.current = null;
      }
      cleanup();
    };
  }, [downloadId, startPos]);

  let badge = null;
  if (cache) {
    let label = null;
    if (cache.type === "file") {
      const got = formatBytes(cache.sizeBytes);
      const tot = cache.totalBytes ? " / " + formatBytes(cache.totalBytes) : "";
      label =
        cache.status === "completed"
          ? `已缓存 ${got}${tot}`
          : `边下边播 · ${got}${tot}`;
    } else if (cache.total > 0) {
      label =
        cache.status === "completed"
          ? `已缓存 ${cache.downloaded}/${cache.total}`
          : `边下边播 · 已缓存 ${cache.downloaded}/${cache.total}`;
    }
    if (label) {
      badge = (
        <div
          className="offline-cache-badge"
          style={{
            position: "absolute",
            top: 8,
            left: 8,
            zIndex: 5,
            background: "rgba(0,0,0,0.55)",
            color: "#fff",
            fontSize: 12,
            padding: "3px 8px",
            borderRadius: 6,
            pointerEvents: "none",
          }}
        >
          {label}
        </div>
      );
    }
  }

  // 关键修复：container 必须始终挂载在 DOM 中，否则 start() 内
  // `containerRef.current` 为 null 会提前 return，导致 loading 永远无法置 false，
  // 播放框卡死在"加载离线视频…"。loading / error 改为绝对定位遮罩覆盖在容器之上。
  // 加载动画中的实时缓存进度文案：让用户知道"正在下载，而非卡死"。
  let cacheHint = null;
  if (cache) {
    if (cache.type === "file") {
      const got = formatBytes(cache.sizeBytes);
      const tot = cache.totalBytes ? " / " + formatBytes(cache.totalBytes) : "";
      cacheHint = `正在缓存 ${got}${tot}`;
    } else if (cache.total > 0) {
      cacheHint = `正在缓存 ${cache.downloaded}/${cache.total} 个分片`;
    }
  }

  return (
    <div className="offline-player" style={{ position: "relative" }}>
      {badge}
      <div ref={containerRef} className="detail-dplayer" />
      {state.loading && (
        <div className="player-loading">
          <span>{cacheHint || "加载离线视频…"}</span>
          {state.error && <span className="offline-loading-err">{state.error}</span>}
        </div>
      )}
      {!state.loading && state.error && (
        <div className="player-empty">
          <VideoIcon size={32} color="var(--text3)" strokeWidth={1.5} />
          <p>{state.error}</p>
        </div>
      )}
      {!state.loading && state.autoplayBlocked && (
        <div
          className="player-empty"
          style={{ cursor: "pointer" }}
          onClick={() => {
            const video = containerRef.current?.querySelector("video");
            if (!video) return;
            video
              .play()
              .then(() => setState({ loading: false, error: "", autoplayBlocked: false }))
              .catch((e) => opWarn("手动播放仍被拒绝:", e));
          }}
        >
          <PlayIcon size={32} color="var(--accent)" />
          <p>点击播放</p>
        </div>
      )}
    </div>
  );
}
