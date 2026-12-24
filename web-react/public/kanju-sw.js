/* kanju-sw.js — 边下边播（渐进式本地播放）Service Worker
 *
 * 拦截同源 /__kanju_local__/<id> 请求，从 IndexedDB(kanju-offline) 读取正在下载中
 * 的直链视频分片（chunk/i），以 HTTP Range 形式返回，使浏览器在文件仅下载了一部分
 * 时即可立即解码播放，并随下载推进持续请求后续 Range —— 即"先下本地、再播已下部分"
 * 的无缝渐进播放。下载与解码完全并行、互不阻塞。
 *
 * 非本路径的请求一律走默认网络，不做任何缓存。
 */

const DB_NAME = "kanju-offline";
const DB_VERSION = 1;
const STORE_DOWNLOADS = "downloads";
const STORE_SEGMENTS = "segments";
const CHUNK = 1024 * 1024; // 1 MiB，须与 downloadManager.downloadFile 保持一致
const PREFIX = "/__kanju_local__/";

let dbPromise = null;
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    // 处理版本升级：首次创建或版本变更时执行 Schema 迁移
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      const oldVersion = event.oldVersion;
      if (oldVersion < 1) {
        // 初次创建包含全部对象存储
        if (!db.objectStoreNames.contains(STORE_DOWNLOADS)) {
          db.createObjectStore(STORE_DOWNLOADS, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_SEGMENTS)) {
          db.createObjectStore(STORE_SEGMENTS);
        }
      }
      // 未来升级到 DB_VERSION > 1 时，在此处追加 if (oldVersion < N) { ... } 块
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function idbGet(db, store, key) {
  return new Promise((resolve, reject) => {
    const r = db.transaction(store, "readonly").objectStore(store).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

// 解析 Range 头，返回 [start, end] 闭区间；end 夹紧到已下载末尾，start 保留（供等待分支判断）。
// 支持 bytes=start-end、bytes=N-（open-ended）、bytes=-N（suffix，最后 N 字节）。
function parseRange(header, received) {
  if (!header) return [0, Math.max(0, received - 1)];
  const m = /bytes=(\d*)-(\d*)/.exec(header);
  if (!m) return [0, Math.max(0, received - 1)];
  if (m[1] === "" && m[2] !== "") {
    // suffix form bytes=-N：最后 N 字节（moov-at-end 探测等场景）
    const n = parseInt(m[2], 10);
    if (n <= 0) return [0, -1]; // 空区间
    const start = Math.max(0, received - n);
    return [start, Math.max(0, received - 1)];
  }
  let start = m[1] === "" ? 0 : parseInt(m[1], 10);
  let end = m[2] === "" ? received - 1 : parseInt(m[2], 10);
  if (end > received - 1) end = received - 1;
  if (start < 0) start = 0;
  if (end < start) end = start;
  return [start, end];
}

async function serveLocal(request, id) {
  const db = await openDB();
  const meta = await idbGet(db, STORE_DOWNLOADS, id);
  if (!meta) return new Response("not found", { status: 404 });

  // 旧式整 blob 下载（已完成）直接作为整体源；新分片下载走 chunk/i。
  const fileBlob = await idbGet(db, STORE_SEGMENTS, `${id}:file`);
  let source = "chunks";
  let received = meta.sizeBytes || 0;
  if (fileBlob) {
    source = "file";
    received = fileBlob.size;
  }

  const mime = meta.mimeType || "video/mp4";
  const total = meta.totalBytes || 0;
  const totalStr = total > 0 ? String(total) : "*";

  // 首批字节尚未落盘时，短等一下（OfflinePlayer 已分批落盘后才请求，通常直接命中）。
  let waited = 0;
  while (received === 0 && waited < 10000) {
    await new Promise((r) => setTimeout(r, 300));
    waited += 300;
    const m2 = await idbGet(db, STORE_DOWNLOADS, id);
    if (m2 && m2.sizeBytes > 0) {
      received = m2.sizeBytes;
      break;
    }
  }

  if (received === 0) {
    // 还没数据：返回空 206（unsatisfied），浏览器会自行稍后重试。
    return new Response(null, {
      status: 206,
      headers: {
        "Content-Type": mime,
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes */${totalStr}`,
        "Content-Length": "0",
      },
    });
  }

  // 请求超出已下载范围时，等待下载追上来（有界，最多 ~60s），避免无限空转。
  async function ensureAvailable(start) {
    let w = 0;
    while (start >= received && w < 60000) {
      await new Promise((r) => setTimeout(r, 500));
      w += 500;
      const m2 = await idbGet(db, STORE_DOWNLOADS, id);
      if (m2 && m2.sizeBytes > start) {
        received = m2.sizeBytes;
        break;
      }
    }
    return received;
  }

  const rangeHeader = request.headers.get("Range");
  let [start, end] = parseRange(rangeHeader, received);

  if (start >= received) {
    const recvNow = await ensureAvailable(start);
    if (start >= recvNow) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${totalStr}` },
      });
    }
    end = Math.min(end, recvNow - 1);
  }

  let body;
  if (source === "file") {
    body = fileBlob.slice(start, end + 1);
  } else {
    const firstChunk = Math.floor(start / CHUNK);
    const lastChunk = Math.floor(end / CHUNK);
    const parts = [];
    for (let ci = firstChunk; ci <= lastChunk; ci++) {
      const blob = await idbGet(db, STORE_SEGMENTS, `${id}:chunk/${ci}`);
      if (!blob) break; // 顺序下载：此前的分片必已落盘，正常不会缺
      const arr = new Uint8Array(await blob.arrayBuffer());
      const chunkStart = ci * CHUNK;
      const s = Math.max(0, start - chunkStart);
      const e = Math.min(arr.length, end - chunkStart + 1);
      if (e > s) parts.push(arr.subarray(s, e));
    }
    body = new Blob(parts, { type: mime });
  }

  const len = body.size;
  if (len === 0) {
    // 请求的区间没有任何可交付字节（如 start 落在已存前缀的空洞内）：不能
    // 返回声明非零长度的空 body——浏览器报 ERR_CONTENT_LENGTH_MISMATCH。
    // 按 unsatisfied 处理，video 会稍后重试。
    return new Response(null, {
      status: 206,
      headers: {
        "Content-Type": mime,
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes */${totalStr}`,
        "Content-Length": "0",
      },
    });
  }
  // Content-Range 以实际交付为准：理论区间 [start,end] 可能因上游分块缺失
  // 被截断，声明超出实际交付字节违反 RFC，媒体元素会判网络错误。
  const deliveredEnd = start + len - 1;
  return new Response(body, {
    status: 206,
    headers: {
      "Content-Type": mime,
      "Accept-Ranges": "bytes",
      "Content-Range": `bytes ${start}-${deliveredEnd}/${totalStr}`,
      "Content-Length": String(len),
    },
  });
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin === self.location.origin && url.pathname.startsWith(PREFIX)) {
    const rawId = decodeURIComponent(url.pathname.slice(PREFIX.length));
    // 校验下载 ID：ID 由 dlId(标题::站源::线路::集名) 组成，片名或集名
    // 可含 "/"（如「上/下部」）等字符——includes("/") 校验会把这类合法
    // 播放请求直接 400（恒 400 死路）。IndexedDB key 无注入面、不落
    // 文件系统，任意字符串都是独立 key，唯一要防的是空 id 与控制字符。
    if (!rawId || /[\u0000-\u001f\u007f]/.test(rawId)) {
      event.respondWith(new Response("invalid id", { status: 400 }));
      return;
    }
    event.respondWith(
      serveLocal(req, rawId).catch(() => new Response("internal error", { status: 500 }))
    );
  }
  // 其余请求：默认网络行为，本 SW 不拦截、不缓存。
});
