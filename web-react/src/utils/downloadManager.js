// Offline download engine.
// Resolves a play URL, then downloads the media into IndexedDB:
//   - HLS (m3u8): fetch master/variant playlist, pick the lowest-bandwidth
//     rendition, download every .ts segment (+ AES key / init map if present),
//     rewrite the playlist to a `kanju://` virtual scheme and store it.
//   - direct file (mp4/...): download the whole blob.
//   - iframe: unsupported.
// Progress is broadcast via a tiny pub/sub so the UI can reflect state live.

import { api } from "../api";
import { putDownload, getDownload, putSegment, getSegment } from "./offlineDb";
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

async function fetchBlob(url) {
  const res = await fetch(proxyURL(url));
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

// Build a progress snapshot from a base metadata object.
function snapshotOf(meta) {
  return {
    id: meta.id,
    status: meta.status,
    totalSegments: meta.totalSegments,
    downloadedSegments: meta.downloadedSegments,
    sizeBytes: meta.sizeBytes,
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
  let key = null;
  let map = null;
  let mediaSequence = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith("#EXT-X-MEDIA-SEQUENCE")) {
      mediaSequence = parseInt(line.split(":")[1], 10) || 0;
    } else if (line.startsWith("#EXT-X-KEY")) {
      const attrs = parseAttributes(line);
      if (attrs.METHOD && attrs.METHOD !== "NONE" && attrs.URI) {
        key = { uri: attrs.URI, iv: attrs.IV || null };
      }
    } else if (line.startsWith("#EXT-X-MAP")) {
      const attrs = parseAttributes(line);
      if (attrs.URI) map = { uri: attrs.URI };
    } else if (line && !line.startsWith("#")) {
      segments.push(line);
    }
  }
  return { segments, key, map, mediaSequence };
}

// Rewrite a media playlist into the `kanju://` virtual scheme so playback can
// serve every piece from IndexedDB offline.
function buildLocalPlaylist(text, segments, key, map, downloadId) {
  const lines = text.split(/\r?\n/);
  let segIndex = 0;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (line.startsWith("#EXT-X-KEY")) {
      line = line.replace(/URI="([^"]*)"/, `URI="kanju://${downloadId}/key"`);
    } else if (line.startsWith("#EXT-X-MAP")) {
      line = line.replace(/URI="([^"]*)"/, `URI="kanju://${downloadId}/map"`);
    } else if (line.trim() && !line.startsWith("#")) {
      // a media segment line -> replace with virtual scheme
      line = `kanju://${downloadId}/seg/${segIndex}`;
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

async function downloadHls(downloadId, realUrl, meta, onProgress) {
  logInfo("[download] HLS start id=", downloadId, "url=", realUrl);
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

  meta.totalSegments = segments.length + (key ? 1 : 0) + (map ? 1 : 0);
  meta.downloadedSegments = 0;
  meta.sizeBytes = 0;
  await putDownload({ ...meta });

  // key
  if (key) {
    const kb = await fetchBlob(resolveUrl(mediaUrl, key.uri));
    await putSegment(downloadId, "key", kb);
    meta.downloadedSegments++;
    meta.sizeBytes += kb.size;
    onProgress();
  }
  // init map (fMP4)
  if (map) {
    const mb = await fetchBlob(resolveUrl(mediaUrl, map.uri));
    await putSegment(downloadId, "map", mb);
    meta.downloadedSegments++;
    meta.sizeBytes += mb.size;
    onProgress();
  }

  // segments (limited concurrency) — use the array index as the deterministic
  // segment key so concurrent workers never collide on the same name.
  await mapWithConcurrency(segments, 6, async (segUri, idx) => {
    const blob = await fetchBlob(resolveUrl(mediaUrl, segUri));
    await putSegment(downloadId, String(idx), blob);
    meta.downloadedSegments++;
    meta.sizeBytes += blob.size;
    onProgress();
  });

  const localPlaylist = buildLocalPlaylist(mediaText, segments, key, map, downloadId);
  meta.localPlaylist = localPlaylist;
  meta.status = "completed";
  await putDownload({ ...meta });
}

async function downloadFile(downloadId, realUrl, meta, onProgress) {
  logInfo("[download] FILE start id=", downloadId, "url=", realUrl);
  meta.totalSegments = 1;
  meta.downloadedSegments = 0;
  meta.sizeBytes = 0;
  await putDownload({ ...meta });
  const blob = await fetchBlob(realUrl);
  await putSegment(downloadId, "file", blob);
  meta.downloadedSegments = 1;
  meta.sizeBytes = blob.size;
  onProgress();
  meta.status = "completed";
  await putDownload({ ...meta });
}

// ---- public API ----

export async function isDownloaded(id) {
  const d = await getDownload(id);
  return !!(d && d.status === "completed");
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
  } = opts;
  if (!id || !epUrl) throw new Error("缺少下载参数");
  if (states.get(id) && states.get(id).status === "downloading") {
    logWarn("[download] 已在下载中 id=", id);
    return;
  }

  const baseMeta = {
    id,
    subjectId,
    title: title || "",
    episodeTitle: episodeTitle || "",
    cover: cover || "",
    sourceName: sourceName || "",
    type: "unknown",
    status: "downloading",
    totalSegments: 0,
    downloadedSegments: 0,
    sizeBytes: 0,
    createdAt: Date.now(),
  };

  const onProgress = () => emit(id, snapshotOf(baseMeta));

  emit(id, snapshotOf(baseMeta));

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
      baseMeta.status = "error";
      baseMeta.error = "该源为内嵌播放页，不支持离线下载";
      await putDownload({ ...baseMeta });
      emit(id, snapshotOf(baseMeta));
      return;
    }

    baseMeta.type = isHls ? "hls" : "file";
    await putDownload({ ...baseMeta });

    if (isHls) {
      await downloadHls(id, realUrl, baseMeta, onProgress);
    } else {
      await downloadFile(id, realUrl, baseMeta, onProgress);
    }
    emit(id, snapshotOf(baseMeta));
    logInfo("[download] completed id=", id, "size=", baseMeta.sizeBytes);
  } catch (e) {
    logError("[download] failed id=", id, e);
    baseMeta.status = "error";
    baseMeta.error = e.message || String(e);
    try {
      await putDownload({ ...baseMeta });
    } catch {}
    emit(id, snapshotOf(baseMeta));
  }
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
    await downloadEpisode(opts);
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
    const b = await getSegment(id, "file");
    if (!b) throw new Error("文件数据缺失");
    blob = b;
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
