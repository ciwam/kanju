// IndexedDB-backed offline storage for downloaded episodes.
// Two object stores:
//   - "downloads": metadata per downloaded episode (keyPath "id")
//   - "segments":  raw blobs, keyed by `${downloadId}:${key}`
//                   key ∈ {"file", "key", "0".."N-1"} for HLS segments

const DB_NAME = "kanju-offline";
const DB_VERSION = 1;
const STORE_DOWNLOADS = "downloads";
const STORE_SEGMENTS = "segments";

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DOWNLOADS)) {
        db.createObjectStore(STORE_DOWNLOADS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_SEGMENTS)) {
        db.createObjectStore(STORE_SEGMENTS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(db, store, mode) {
  return db.transaction(store, mode).objectStore(store);
}

function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// ---- downloads ----

export async function putDownload(meta) {
  const db = await openDB();
  await reqToPromise(tx(db, STORE_DOWNLOADS, "readwrite").put(meta));
  return meta;
}

export async function getDownload(id) {
  const db = await openDB();
  return reqToPromise(tx(db, STORE_DOWNLOADS, "readonly").get(id));
}

export async function getAllDownloads() {
  const db = await openDB();
  const all = await reqToPromise(tx(db, STORE_DOWNLOADS, "readonly").getAll());
  return (all || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function deleteDownload(id) {
  const db = await openDB();
  // remove metadata
  await reqToPromise(tx(db, STORE_DOWNLOADS, "readwrite").delete(id));
  // remove all segments belonging to this download
  const store = tx(db, STORE_SEGMENTS, "readwrite");
  return new Promise((resolve, reject) => {
    const range = IDBKeyRange.bound(`${id}:`, `${id}:\uffff`);
    const req = store.openCursor(range);
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      } else {
        resolve();
      }
    };
    req.onerror = () => reject(req.error);
  });
}

// ---- segments ----

export async function putSegment(downloadId, key, blob) {
  const db = await openDB();
  await reqToPromise(tx(db, STORE_SEGMENTS, "readwrite").put(blob, `${downloadId}:${key}`));
}

export async function getSegment(downloadId, key) {
  const db = await openDB();
  return reqToPromise(tx(db, STORE_SEGMENTS, "readonly").get(`${downloadId}:${key}`));
}

// 统计某下载已落盘的 chunk/i 个数（downloadFile 重下前清理遗留块用）。
export async function countChunks(downloadId) {
  const db = await openDB();
  const store = tx(db, STORE_SEGMENTS, "readonly");
  return new Promise((resolve, reject) => {
    const range = IDBKeyRange.bound(`${downloadId}:chunk/0`, `${downloadId}:chunk/\uffff`);
    const req = store.openCursor(range, "next");
    let n = 0;
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        // 仅计数 key 形如 chunk/<数字> 的条目
        const k = cursor.key.slice(downloadId.length + 1);
        if (/^chunk\/\d+$/.test(k)) n++;
        cursor.continue();
      } else {
        resolve(n);
      }
    };
    req.onerror = () => reject(req.error);
  });
}

// 删除某下载 key >= chunk/fromIndex 的分块（重下前清理遗留块，防存储泄漏）。
export async function deleteChunksFrom(downloadId, fromIndex) {
  const db = await openDB();
  const store = tx(db, STORE_SEGMENTS, "readwrite");
  return new Promise((resolve, reject) => {
    const range = IDBKeyRange.lowerBound(`${downloadId}:chunk/${fromIndex}`, false);
    const req = store.openCursor(range);
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        const k = cursor.key.slice(downloadId.length + 1);
        if (/^chunk\/\d+$/.test(k) && parseInt(k.slice(6), 10) >= fromIndex) {
          cursor.delete();
        }
        cursor.continue();
      } else {
        resolve();
      }
    };
    req.onerror = () => reject(req.error);
  });
}

// Re-assemble a direct (non-HLS) file from its stored chunks (or the legacy
// whole-blob `file` entry) into a single Blob. Used for export and for the
// non-Service-Worker fallback path where the video is played only once the
// full file has been downloaded.
export async function assembleFileBlob(downloadId) {
  const meta = await getDownload(downloadId);
  if (!meta) return null;
  const fileBlob = await getSegment(downloadId, "file");
  if (fileBlob) return fileBlob;
  const CHUNK = 1024 * 1024;
  const totalBytes = meta.totalBytes || meta.sizeBytes || 0;
  const totalChunks = totalBytes ? Math.ceil(totalBytes / CHUNK) : meta.totalSegments || 0;
  const parts = [];
  for (let i = 0; i < totalChunks; i++) {
    const b = await getSegment(downloadId, "chunk/" + i);
    if (!b) break;
    parts.push(b);
  }
  if (parts.length === 0) return null;
  return new Blob(parts, { type: meta.mimeType || "video/mp4" });
}

// ---- stats ----

export async function getStorageEstimate() {
  if (navigator.storage && navigator.storage.estimate) {
    try {
      return await navigator.storage.estimate();
    } catch {
      /* ignore */
    }
  }
  return { usage: 0, quota: 0 };
}

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}
