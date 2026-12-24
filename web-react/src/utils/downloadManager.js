// Offline download engine.
// Resolves a play URL, then downloads the media into IndexedDB:
//   - HLS (m3u8): fetch master/variant playlist, pick the lowest-bandwidth
//     rendition, download every .ts segment (+ AES key / init map if present),
//     rewrite the playlist to a `kanju://` virtual scheme and store it.
//   - direct file (mp4/...): stream the response and store it as 1 MiB chunks
//     (`chunk/i`) in IndexedDB, updating progress live. The Service Worker
//     (kanju-sw.js) then serves those chunks via HTTP Range so the file can be
//     played progressively (边下边播) while it is still downloading.
//   - iframe: unsupported.
// Progress is broadcast via a tiny pub/sub so the UI can reflect state live.

import { api } from "../api";
import { putDownload, getDownload, deleteDownload, putSegment, getSegment, countChunks, deleteChunksFrom, formatBytes } from "./offlineDb";
import { logInfo, logWarn, logError } from "./logger";

const proxyBase = "/api/proxy/media?url=";
function proxyURL(u) {
  return proxyBase + encodeURIComponent(u);
}

async function fetchText(url) {
  const res = await fetch(proxyURL(url));
  if (!res.ok) throw new Error(`拉取失败 HTTP ${res.status}`);
  return res.text();
}

async function fetchBlobAbort(url, signal) {
  const res = await fetch(proxyURL(url), signal ? { signal } : undefined);
  if (!res.ok) throw new Error(`拉取失败 HTTP ${res.status}`);
  return res.blob();
}

export function resolveUrl(base, rel) {
  try {
    return new URL(rel, base).href;
  } catch {
    return rel;
  }
}

// ---- pub/sub ----

const listeners = new Set();
const states = new Map(); // downloadId -> latest snapshot

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(id, snapshot) {
  states.set(id, snapshot);
  for (const fn of listeners) {
    try {
      fn(id, snapshot);
    } catch (e) {
      logError("[download] listener error", e);
    }
  }
}

export function getState(id) {
  return states.get(id) || null;
}

// ---- pause / cancel control ----
// Each actively-running download owns an AbortController. `mode` records whether
// the abort was triggered for a pause (keep partial data, status -> "paused")
// or a cancel (delete the whole record). When no fetch is in flight at abort
// time, the abort promise never rejects, so we also branch on `mode` after the
// download routine returns.

const abortControllers = new Map(); // id -> { controller: AbortController, mode: null|"pause"|"cancel" }

// Resolve the terminal state implied by `mode` after a paused/cancelled run.
// Returns a promise if the mode needs handling, or null when the run should be
// treated as a normal completion.
function finalizeByMode(meta, ctrl) {
  if (ctrl.mode === "cancel") {
    return deleteDownload(meta.id).then(() => {
      states.delete(meta.id);
      emit(meta.id, { id: meta.id, status: "deleted" });
    });
  }
  if (ctrl.mode === "pause") {
    meta.status = "paused";
    return putDownload({ ...meta }).then(() => emit(meta.id, snapshotOf(meta)));
  }
  return null;
}

// Build a progress snapshot from a base metadata object.
function snapshotOf(meta) {
  return {
    id: meta.id,
    status: meta.status,
    type: meta.type || null,
    totalSegments: meta.totalSegments,
    downloadedSegments: meta.downloadedSegments,
    sizeBytes: meta.sizeBytes,
    totalBytes: meta.totalBytes || 0,
    error: meta.error || null,
  };
}

// ---- m3u8 parsing ----

function parseAttributes(line) {
  // line like: #EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=1280x720,CODECS="..."
  const attrs = {};
  const m = line.match(/^[^:]*:(.*)$/);
  if (!m) return attrs;
  const body = m[1];
  const re = /([A-Z0-9-]+)=("([^"]*)"|([^,]*))/g;
  let mm;
  while ((mm = re.exec(body))) {
    const key = mm[1];
    const val = mm[3] !== undefined ? mm[3] : mm[4];
    attrs[key] = val;
  }
  return attrs;
}

function parseVariants(text) {
  const lines = text.split(/\r?\n/);
  const variants = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("#EXT-X-STREAM-INF")) {
      const attrs = parseAttributes(line);
      const uri = (lines[i + 1] || "").trim();
      if (uri && !uri.startsWith("#")) {
        variants.push({
          uri,
          bandwidth: parseInt(attrs.BANDWIDTH || "0", 10) || 0,
        });
      }
    }
  }
  return variants;
}

function parseMediaPlaylist(text) {
  const lines = text.split(/\r?\n/);
  const segments = [];
  const keyUris = [];
  let sawUnencrypted = false;
  let key = null;
  let map = null;
  let mediaSequence = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("#EXT-X-MEDIA-SEQUENCE")) {
      mediaSequence = parseInt(line.split(":")[1], 10) || 0;
    } else if (line.startsWith("#EXT-X-KEY")) {
      const attrs = parseAttributes(line);
      if (attrs.METHOD === "NONE") {
        sawUnencrypted = true;
      } else if (attrs.URI) {
        keyUris.push(attrs.URI);
        key = { uri: attrs.URI, iv: attrs.IV || null };
      }
    } else if (line.startsWith("#EXT-X-MAP")) {
      const attrs = parseAttributes(line);
      if (attrs.URI) map = { uri: attrs.URI };
      // EXT-X-MAP 可带 BYTERANGE 属性（fMP4 init 区间），本地清单重写只换
      // URI，Range 会落空。
      if (attrs.BYTERANGE) {
        throw new Error("该清单为分段区间（BYTERANGE）类型，暂不支持离线下载");
      }
    } else if (line.startsWith("#EXT-X-BYTERANGE")) {
      // 下载器按整文件抓取每个分片，BYTERANGE 清单会重复下载同一文件且
      // 本地重写清单丢失区间信息。
      throw new Error("该清单为分段区间（BYTERANGE）类型，暂不支持离线下载");
    } else if (line && !line.startsWith("#")) {
      segments.push(line);
    }
  }
  // 密钥轮换（多把 key）或明密文混排时：播放侧每行 KEY 都重写到同一个
  // key blob，导出解密也只持有一把，全部张冠李戴——直接拒绝。
  const distinctKeys = new Set(keyUris).size;
  if (distinctKeys > 1 || (distinctKeys >= 1 && sawUnencrypted)) {
    throw new Error("该清单含多把解密密钥（密钥轮换），暂不支持离线下载");
  }
  return { segments, key, map, mediaSequence };
}

// Rewrite a media playlist into the `kanju://` virtual scheme so playback can
// serve every piece from IndexedDB offline.
function buildLocalPlaylist(text, segments, key, map, downloadId) {
  // downloadId 含 "::"（dlId 分隔符）与可能的任意字符：嵌入 kanju:// URL
  // 必须编码，否则 hls.js 的 URL 解析会把 :: 当非法 scheme 分隔破坏整条
  // 清单。读侧（OfflinePlayer loader._resolve）已 decodeURIComponent。
  const encId = encodeURIComponent(downloadId);
  const lines = text.split(/\r?\n/);
  let segIndex = 0;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (line.startsWith("#EXT-X-KEY")) {
      line = line.replace(/URI="([^"]*)"/, `URI="kanju://${encId}/key"`);
    } else if (line.startsWith("#EXT-X-MAP")) {
      line = line.replace(/URI="([^"]*)"/, `URI="kanju://${encId}/map"`);
    } else if (line.trim() && !line.startsWith("#")) {
      // a media segment line -> replace with virtual scheme
      line = `kanju://${encId}/seg/${segIndex}`;
      segIndex++;
    }
    out.push(line);
  }
  return out.join("\n");
}

// ---- concurrency helper ----

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let idx = 0;
  const runners = [];
  for (let i = 0; i < Math.min(limit, items.length); i++) {
    runners.push(
      (async () => {
        while (idx < items.length) {
          const cur = idx++;
          results[cur] = await worker(items[cur], cur);
        }
      })()
    );
  }
  await Promise.all(runners);
  return results;
}

// ---- download flows ----

async function downloadHls(downloadId, realUrl, meta, onProgress, ctrl, resume) {
  logInfo("[download] HLS start id=", downloadId, "resume=", !!resume, "url=", realUrl);
  const masterText = await fetchText(realUrl);
  const variants = parseVariants(masterText);
  let mediaUrl = realUrl;
  let mediaText = masterText;
  if (variants.length > 0) {
    variants.sort((a, b) => a.bandwidth - b.bandwidth); // lowest bandwidth = smallest
    mediaUrl = resolveUrl(realUrl, variants[0].uri);
    mediaText = await fetchText(mediaUrl);
  }
  if (!/#EXT-X-ENDLIST/.test(mediaText)) {
    throw new Error("直播流不支持离线下载");
  }
  const { segments, key, map, mediaSequence } = parseMediaPlaylist(mediaText);
  if (segments.length === 0) {
    throw new Error("未解析到可下载的分片");
  }

  // Record key/map info so the export routine can decrypt + re-container later.
  meta.hasKey = !!key;
  meta.hasMap = !!map;
  if (key) {
    if (key.iv) {
      meta.keyIv = key.iv.replace(/^0x/, "");
      meta.keyConstant = true;
    } else {
      meta.keyIv = intToBeHex(mediaSequence);
      meta.keyConstant = false;
    }
  }

  // Build the local (kanju://) playlist up-front. Progressive playback reads
  // this manifest and simply waits for any not-yet-downloaded segment, so the
  // player can start as soon as the first segments land — no need to block on
  // the whole episode finishing (see OfflinePlayer / OfflineLoader).
  meta.localPlaylist = buildLocalPlaylist(mediaText, segments, key, map, downloadId);

  // On a fresh download we reset counters; on resume we keep the persisted
  // progress (already-downloaded segments are counted in meta).
  if (!resume) {
    meta.totalSegments = segments.length + (key ? 1 : 0) + (map ? 1 : 0);
    meta.downloadedSegments = 0;
    meta.sizeBytes = 0;
  }
  await putDownload({ ...meta });

  // key
  if (key) {
    let kb = resume ? await getSegment(downloadId, "key") : null;
    if (!kb) {
      kb = await fetchBlobAbort(resolveUrl(mediaUrl, key.uri), ctrl.controller.signal);
      if (ctrl.mode === "cancel") return;
      await putSegment(downloadId, "key", kb);
      meta.downloadedSegments++;
      meta.sizeBytes += kb.size;
    }
    onProgress();
  }
  // init map (fMP4)
  if (map) {
    let mb = resume ? await getSegment(downloadId, "map") : null;
    if (!mb) {
      mb = await fetchBlobAbort(resolveUrl(mediaUrl, map.uri), ctrl.controller.signal);
      if (ctrl.mode === "cancel") return;
      await putSegment(downloadId, "map", mb);
      meta.downloadedSegments++;
      meta.sizeBytes += mb.size;
    }
    onProgress();
  }

  // segments (limited concurrency) — use the array index as the deterministic
  // segment key so concurrent workers never collide on the same name.
  // On resume, segments already stored in IndexedDB are skipped (their count
  // is already reflected in meta.downloadedSegments).
  await mapWithConcurrency(segments, 6, async (segUri, idx) => {
    if (ctrl.mode === "cancel" || ctrl.controller.signal.aborted) return;
    const existing = resume ? await getSegment(downloadId, String(idx)) : null;
    if (existing) return;
    const blob = await fetchBlobAbort(resolveUrl(mediaUrl, segUri), ctrl.controller.signal);
    if (ctrl.mode === "cancel") return; // cancel raced the fetch; discard
    await putSegment(downloadId, String(idx), blob);
    meta.downloadedSegments++;
    meta.sizeBytes += blob.size;
    onProgress();
  });
  if (ctrl.mode === "cancel" || ctrl.mode === "pause") return;

  // localPlaylist was built up-front (see above); just mark the run complete.
  meta.status = "completed";
  await putDownload({ ...meta });
}

async function downloadFile(downloadId, realUrl, meta, onProgress, ctrl, resume) {
  logInfo("[download] FILE start id=", downloadId, "resume=", !!resume, "url=", realUrl);
  const CHUNK = 1024 * 1024; // 1 MiB，须与 kanju-sw.js 保持一致
  meta.type = "file";
  meta.chunked = true;
  meta.localPlaylist = null;

  // Resume: a completed legacy whole-blob download can be reused directly.
  // Otherwise (no HTTP Range resume support from the upstream proxy) we restart
  // from the beginning, overwriting any half-written chunks.
  if (resume) {
    const existing = await getSegment(downloadId, "file");
    if (existing) {
      meta.downloadedSegments = 1;
      meta.sizeBytes = existing.size;
      meta.totalBytes = existing.size;
      meta.mimeType = existing.type || "video/mp4";
      meta.status = "completed";
      await putDownload({ ...meta });
      emit(downloadId, snapshotOf(meta));
      return;
    }
  }

  if (!resume) {
    meta.totalSegments = 0;
    meta.downloadedSegments = 0;
    meta.sizeBytes = 0;
    meta.totalBytes = 0;
  } else {
    // 分片直链的 resume：上游不支持 Range 续传，走「从头重下、覆盖半写块」。
    // 此时旧计数（sizeBytes 可能高达数十字节 Mi）描述的是上一轮的状态，若不
    // 重置，首次 flush 前 SW 会把遗留 chunk 当可用前缀、进度条先显示旧值再
    // 跌回 0。重置计数并清理上一轮遗留块（源内容变短时旧 chunk/i 永不再被
    // 覆盖，成为索引外存储泄漏）。
    const priorChunks = await countChunks(downloadId);
    if (priorChunks > 0) {
      await deleteChunksFrom(downloadId, 0);
    }
    meta.totalSegments = 0;
    meta.downloadedSegments = 0;
    meta.sizeBytes = 0;
    meta.totalBytes = 0;
  }
  await putDownload({ ...meta });

  const res = await fetch(proxyURL(realUrl), ctrl.controller.signal ? { signal: ctrl.controller.signal } : undefined);
  if (ctrl.mode === "cancel") return; // discard partial
  if (!res.ok) throw new Error(`拉取失败 HTTP ${res.status}`);
  if (!res.body || !res.body.getReader) throw new Error("上游不支持流式下载");

  // Know the full size up-front when the proxy reports Content-Length; this lets
  // the Service Worker emit a definite Content-Range total and the UI show a
  // precise "downloaded / total" figure.
  const totalBytes = parseInt(res.headers.get("Content-Length") || "0", 10) || 0;
  // mimeType 兜底不能用代理的 octet-stream 兜底值——SW serveLocal 会把它
  // 原样回给 <video>，iOS Safari 对 application/octet-stream 的媒体拒播。
  // 直链下载本身即视频场景，缺头时按 mp4 处理。
  const rawCT = (res.headers.get("Content-Type") || "").toLowerCase();
  const mimeType =
    !rawCT || rawCT.startsWith("application/octet-stream")
      ? "video/mp4"
      : res.headers.get("Content-Type");
  meta.totalBytes = totalBytes;
  meta.mimeType = mimeType;
  meta.totalSegments = totalBytes ? Math.ceil(totalBytes / CHUNK) : 0;
  await putDownload({ ...meta });
  emit(downloadId, snapshotOf(meta));

  const reader = res.body.getReader();
  let buffer = new Uint8Array(CHUNK);
  let bufLen = 0;
  let chunkIndex = 0;
  let received = 0;
  // 已真实落盘的字节数（chunkIndex * CHUNK 语义）。SW serveLocal 以 meta.sizeBytes
  // 作为「可用前缀」边界：若把它设为网络已读量 received，最后一个不满 1MiB 的
  // 内存尾部会被当作已落盘——SW 按该边界读 chunk 得到 undefined，返回空 body
  // 却声明非零 Content-Length → ERR_CONTENT_LENGTH_MISMATCH，边下边播在前沿
  // 反复报错。sizeBytes 必须只含已 putSegment 的字节。
  let storedBytes = 0;

  // Persist one 1 MiB chunk and advance progress so the Service Worker can
  // start serving the downloaded prefix immediately (边下边播).
  const flush = async (bytes) => {
    const blob = new Blob([bytes], { type: "application/octet-stream" });
    await putSegment(downloadId, "chunk/" + chunkIndex, blob);
    chunkIndex++;
    storedBytes += bytes.length;
    meta.sizeBytes = storedBytes;
    meta.downloadedSegments = chunkIndex;
    await putDownload({ ...meta });
    onProgress();
  };

  try {
    let streamDone = false;
    while (!streamDone) {
      if (ctrl.mode === "cancel" || ctrl.controller.signal.aborted) return;
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      received += value.length;
      // Fill the buffer; whenever it reaches a full chunk, flush and continue
      // with any remainder (handles reads larger than CHUNK too).
      let off = 0;
      while (off < value.length) {
        const space = CHUNK - bufLen;
        const take = Math.min(space, value.length - off);
        buffer.set(value.subarray(off, off + take), bufLen);
        bufLen += take;
        off += take;
        if (bufLen === CHUNK) {
          if (ctrl.mode === "cancel") return;
          await flush(buffer);
          buffer = new Uint8Array(CHUNK);
          bufLen = 0;
        }
      }
    }
    if (bufLen > 0 && ctrl.mode !== "cancel") {
      await flush(buffer.subarray(0, bufLen));
    }
  } catch (e) {
    if (e && e.name === "AbortError") return; // pause/cancel
    throw e;
  }

  if (ctrl.mode === "cancel" || ctrl.mode === "pause") return;

  meta.status = "completed";
  meta.sizeBytes = storedBytes;
  meta.downloadedSegments = chunkIndex;
  meta.totalSegments = totalBytes ? Math.ceil(totalBytes / CHUNK) : chunkIndex;
  await putDownload({ ...meta });
  emit(downloadId, snapshotOf(meta));
}

// ---- public API ----

export async function isDownloaded(id) {
  const d = await getDownload(id);
  return !!(d && d.status === "completed");
}

// Core download routine shared by fresh downloads and resume.
// `resume` keeps already-stored segments (status stays "downloading"); the
// caller is responsible for having paused the previous run first.
async function runDownload(meta, epUrl, resume) {
  const id = meta.id;
  const onProgress = () => emit(id, snapshotOf(meta));

  meta.status = "downloading";
  await putDownload({ ...meta });
  emit(id, snapshotOf(meta));

  const ctrl = { controller: new AbortController(), mode: null };
  abortControllers.set(id, ctrl);

  try {
    const res = await api.getPlayUrl(epUrl);
    if (!res.isSuccess) {
      throw new Error(res.errorMsg || "获取播放地址失败");
    }
    const realUrl = res.url;
    const type = (res.type || "").toLowerCase();
    const isHls =
      type.includes("m3u8") ||
      /\.m3u8(\?|$)/i.test(realUrl) ||
      /\.m3u(\?|$)/i.test(realUrl);
    const isIframe = type.includes("iframe");

    if (isIframe) {
      meta.status = "error";
      meta.error = "该源为内嵌播放页，不支持离线下载";
      await putDownload({ ...meta });
      emit(id, snapshotOf(meta));
      return;
    }

    meta.type = isHls ? "hls" : "file";
    if (isHls) {
      await downloadHls(id, realUrl, meta, onProgress, ctrl, resume);
    } else {
      await downloadFile(id, realUrl, meta, onProgress, ctrl, resume);
    }

    // A pause/cancel requested mid-run makes the routine return early without
    // setting status="completed"; honor that mode here (also covers the case
    // where no fetch was in flight when the abort fired, so no AbortError).
    const finalized = finalizeByMode(meta, ctrl);
    if (finalized) {
      await finalized;
      return;
    }

    emit(id, snapshotOf(meta));
    logInfo("[download] completed id=", id, "size=", meta.sizeBytes);
  } catch (e) {
    if (e && e.name === "AbortError") {
      const finalized = finalizeByMode(meta, ctrl);
      if (finalized) {
        await finalized;
        return;
      }
    }
    logError("[download] failed id=", id, e);
    meta.status = "error";
    meta.error = e.message || String(e);
    try {
      await putDownload({ ...meta });
    } catch {}
    emit(id, snapshotOf(meta));
  } finally {
    abortControllers.delete(id);
  }
}

export async function downloadEpisode(opts) {
  const {
    id,
    subjectId,
    title,
    episodeTitle,
    cover,
    sourceName,
    epUrl,
    fromQueue, // 批量队列路径标记：见下方「取消跳过」守卫
  } = opts;
  if (!id || !epUrl) throw new Error("缺少下载参数");
  // in-flight 守卫：states 快照要等 runDownload 内首个 await putDownload 后的
  // emit 才存在，双击/批量队列并发命中同一集会同时穿过 states 守卫，两个例程
  // 互相覆盖 abortControllers、交错写同一 chunk 键。abortControllers.set 在
  // runDownload 里同步执行，用「controller 已存在」判定占用是原子的。
  if (abortControllers.has(id) || (states.get(id) && states.get(id).status === "downloading")) {
    logWarn("[download] 已在下载中 id=", id);
    return;
  }
  // 【仅批量队列】排队期间用户可能已「取消」该集（记录被删除）。此时
  // 不应重新开始下载——重查持久化记录，已不存在（被取消）则跳过。
  // 不能无条件启用：首次单集/边下边播下载路径中记录尚不存在是正常
  // 状态（由 runDownload 内部创建），无差别守卫会让首次下载静默跳过
  // （回归：用户点「边下边播」只得到「缓存准备超时」）。
  if (fromQueue) {
    const persisted = await getDownload(id);
    if (!persisted) {
      logInfo("[download] 排队期间已被取消，跳过 id=", id);
      return;
    }
  }

  const baseMeta = {
    id,
    subjectId,
    title: title || "",
    episodeTitle: episodeTitle || "",
    cover: cover || "",
    sourceName: sourceName || "",
    epUrl: epUrl || "", // persisted so a paused download can resume later
    type: "unknown",
    status: "downloading",
    totalSegments: 0,
    downloadedSegments: 0,
    sizeBytes: 0,
    createdAt: Date.now(),
  };

  await runDownload(baseMeta, epUrl, false);
}

// Pause an in-progress download. The running routine notices the abort, keeps
// whatever segments were already stored, and flips the record to "paused".
export function pauseDownload(id) {
  const ctrl = abortControllers.get(id);
  if (!ctrl) return;
  ctrl.mode = "pause";
  ctrl.controller.abort();
}

// Cancel an in-progress OR paused download: stop the run (if any) and delete
// the whole record + its segments.
export async function cancelDownload(id) {
  const ctrl = abortControllers.get(id);
  if (ctrl) {
    ctrl.mode = "cancel";
    ctrl.controller.abort();
    // finalizeByMode (hit via the catch or post-run check) deletes the record.
    return;
  }
  // Not currently running (e.g. paused/queued and no live controller): delete now.
  await deleteDownload(id);
  states.delete(id);
  emit(id, { id, status: "deleted" });
}

// Resume a previously paused download. Re-resolves the play URL and continues
// from the last stored segment.
export async function resumeDownload(id) {
  if (abortControllers.has(id)) {
    logWarn("[download] resume 忽略：已在下载中 id=", id);
    return;
  }
  const existing = await getDownload(id);
  if (!existing) return;
  if (existing.status !== "paused") return;
  if (!existing.epUrl) {
    existing.status = "error";
    existing.error = "缺少播放地址，无法续传，请删除后重新下载";
    await putDownload({ ...existing });
    emit(id, snapshotOf(existing));
    return;
  }
  await runDownload(existing, existing.epUrl, true);
}


// Batch download a list of episode option objects.
// Strategy: first create a `queued` record for every episode (so the UI can
// show pending items immediately instead of only the one currently downloading),
// then process them sequentially to bound concurrent load.
export async function downloadEpisodes(list) {
  const toDownload = [];
  for (const opts of list) {
    const id = opts.id;
    if (!id) continue;
    const existing = await getDownload(id);
    if (existing && (existing.status === "completed" || existing.status === "downloading")) {
      // already done or in progress — don't reset / re-queue
      continue;
    }
    const queued = {
      id,
      subjectId: opts.subjectId,
      title: opts.title || "",
      episodeTitle: opts.episodeTitle || "",
      cover: opts.cover || "",
      sourceName: opts.sourceName || "",
      epUrl: opts.epUrl || "",
      type: "unknown",
      status: "queued",
      totalSegments: 0,
      downloadedSegments: 0,
      sizeBytes: 0,
      createdAt: Date.now(),
    };
    await putDownload({ ...queued });
    emit(id, snapshotOf(queued));
    toDownload.push(opts);
  }
  for (const opts of toDownload) {
    // eslint-disable-next-line no-await-in-loop
    await downloadEpisode({ ...opts, fromQueue: true });
  }
}

// ---- export to a local video file ----

function hexToBytes(hex) {
  const h = hex.replace(/^0x/, "");
  const out = new Uint8Array(h.length / 2);
  for (let k = 0; k < out.length; k++) out[k] = parseInt(h.substr(k * 2, 2), 16);
  return out;
}

function intToBeHex(n) {
  return BigInt(n).toString(16).padStart(32, "0");
}

// Per-segment AES-128-CBC IV: constant when the playlist declared an explicit
// IV, otherwise derived from the media sequence number (big-endian, +i).
function computeIv(baseHex, constant, i) {
  if (constant) return hexToBytes(baseHex);
  const base = BigInt("0x" + baseHex);
  const iv = (base + BigInt(i)) % (BigInt(1) << BigInt(128));
  return hexToBytes(iv.toString(16).padStart(32, "0"));
}

function safeName(s) {
  return (s || "").replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim().slice(0, 60) || "video";
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Re-assemble an offline download into a single playable file and trigger a
// browser download:
//   - type "file": the stored blob as-is.
//   - type "hls": concatenate every segment (decrypting AES-128 if needed).
//       * plain TS  -> .ts
//       * fMP4 (EXT-X-MAP) -> prepend init segment, output fragmented .mp4
export async function exportDownload(id) {
  const meta = await getDownload(id);
  if (!meta) throw new Error("未找到离线记录");
  if (meta.status !== "completed") throw new Error("该集尚未下载完成");

  let blob;
  let ext;
  if (meta.type === "file") {
    // 直接由已落盘分片组成 Blob：Blob 的 parts 是引用而非拷贝（浏览器按需
    // 拼装），2GB 级文件也不会一次性占满内存。不再做 500MB 上限拦截——
    // 分片本来就在磁盘（IndexedDB）里，导出只是引用重组。
    const CHUNK = 1024 * 1024;
    const totalBytes = meta.totalBytes || meta.sizeBytes || 0;
    const totalChunks = totalBytes ? Math.ceil(totalBytes / CHUNK) : meta.totalSegments || 0;
    const parts = [];
    for (let i = 0; i < totalChunks; i++) {
      const b = await getSegment(id, "chunk/" + i);
      if (!b) break;
      parts.push(b);
    }
    if (parts.length === 0) throw new Error("文件数据缺失");
    blob = new Blob(parts, { type: meta.mimeType || "video/mp4" });
    ext = "mp4";
  } else if (meta.type === "hls") {
    const hasKey = !!meta.hasKey;
    const hasMap = !!meta.hasMap;
    ext = hasMap ? "mp4" : "ts";
    const chunks = [];
    if (hasMap) {
      const mapBlob = await getSegment(id, "map");
      if (mapBlob) chunks.push(new Uint8Array(await mapBlob.arrayBuffer()));
    }
    let aesKey = null;
    if (hasKey) {
      const kb = await getSegment(id, "key");
      if (kb) {
        aesKey = await crypto.subtle.importKey(
          "raw",
          await kb.arrayBuffer(),
          "AES-CBC",
          false,
          ["decrypt"]
        );
      }
    }
    const segCount = meta.totalSegments - (hasKey ? 1 : 0) - (hasMap ? 1 : 0);
    for (let i = 0; i < segCount; i++) {
      const sb = await getSegment(id, String(i));
      if (!sb) break;
      let bytes = new Uint8Array(await sb.arrayBuffer());
      if (aesKey) {
        const iv = computeIv(meta.keyIv, meta.keyConstant, i);
        bytes = new Uint8Array(
          await crypto.subtle.decrypt({ name: "AES-CBC", iv }, aesKey, bytes)
        );
      }
      chunks.push(bytes);
    }
    if (chunks.length === 0) throw new Error("分片数据缺失");
    blob = new Blob(chunks, { type: hasMap ? "video/mp4" : "video/MP2T" });
  } else {
    throw new Error("不支持的导出类型");
  }

  const filename = `${safeName(meta.title)}_${safeName(meta.episodeTitle)}.${ext}`;
  triggerDownload(blob, filename);
  return filename;
}
